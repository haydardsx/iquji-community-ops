package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRPCRejectsUnknownParameters(t *testing.T) {
	e, _ := newTestEngine(t)
	for _, body := range []string{
		`{"jsonrpc":"2.0","id":1,"method":"gateway.status","params":{"unexpected":true}}`,
		`{"jsonrpc":"2.0","id":1,"method":"gateway.capabilities","params":null}`,
		`{"jsonrpc":"2.0","id":1,"method":"gateway.sync_route","params":{"unknown":1}}`,
	} {
		req := httptest.NewRequest(http.MethodPost, "/rpc", bytes.NewBufferString(body))
		rec := httptest.NewRecorder()
		Handler(e).ServeHTTP(rec, req)
		var resp rpcResponse
		if json.Unmarshal(rec.Body.Bytes(), &resp) != nil || resp.Error == nil {
			t.Fatalf("错误参数被接受: %s", rec.Body.String())
		}
	}
}
func TestRPCUnixSocketPermissionsAndShutdown(t *testing.T) {
	e, _ := newTestEngine(t)
	dir, err := os.MkdirTemp("", "slb-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(dir)
	socket := filepath.Join(dir, "rpc.sock")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- ServeUnix(ctx, socket, e) }()
	deadline := time.Now().Add(3 * time.Second)
	for {
		// Listen 创建路径后才设置权限，以一次成功 RPC 作为服务就绪依据。
		if _, err := NewRPCClient(socket).Status(ctx); err == nil {
			info, err := os.Stat(socket)
			if err != nil {
				t.Fatal(err)
			}
			if info.Mode().Perm() != 0600 {
				t.Fatalf("socket 权限: %v", info.Mode())
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("socket 未启动")
		}
		time.Sleep(time.Millisecond)
	}
	client := NewRPCClient(socket)
	status, err := client.Status(ctx)
	if err != nil || status.Driver != "test" {
		t.Fatalf("RPC 状态失败: %v", err)
	}
	if client.Capabilities().Driver != "test" {
		t.Fatal("客户端硬编码能力")
	}
	if err := ServeUnix(ctx, socket, e); err == nil || err.Error() != "GATEWAY_ALREADY_RUNNING" {
		t.Fatalf("活跃 socket 被覆盖: %v", err)
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("未停止")
	}
	if _, err = os.Stat(socket); !os.IsNotExist(err) {
		t.Fatal("socket 未删除")
	}
}
func TestRPCClientRejectsWrongResponseIdentity(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":2,"result":{"driver":"wrong"}}`))
	}))
	defer server.Close()
	client := &RPCClient{Client: &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
	}}}}
	if _, err := client.Status(context.Background()); err == nil {
		t.Fatal("错误响应 id 被接受")
	}
}

func TestLegacyHealthRPCReadsStatusWithoutTriggeringProbe(t *testing.T) {
	e, _ := newTestEngine(t)
	e.state.Routes = map[string]RouteSpec{"app/site": testRoute("app", "site", "revision-1")}
	probes := 0
	e.probe = func(context.Context, BackendTarget) bool { probes++; return true }
	req := httptest.NewRequest(http.MethodPost, "/rpc", bytes.NewBufferString(`{"jsonrpc":"2.0","id":1,"method":"gateway.health_tick","params":{}}`))
	rec := httptest.NewRecorder()
	Handler(&SingleNodeGatewayAdapter{GatewayProvider: e}).ServeHTTP(rec, req)
	var response rpcResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil || response.Error != nil {
		t.Fatalf("旧健康状态接口不兼容: %s", rec.Body.String())
	}
	if probes != 0 || !e.lastHealthTick.IsZero() {
		t.Fatal("只读兼容接口仍触发探活节拍")
	}
}

func TestPluginStopKeepsLastEffectiveRoutesForHostShutdown(t *testing.T) {
	e, driver := newTestEngine(t)
	ctx := context.Background()
	if _, err := e.SyncRoute(ctx, testRoute("app", "site", "revision-1")); err != nil {
		t.Fatal(err)
	}
	before, _ := e.Status(ctx)
	calls := driver.calls
	for attempt := 0; attempt < 2; attempt++ {
		result, err := dispatch(ctx, e, rpcRequest{Method: "plugin.stop", Params: json.RawMessage(`{}`)})
		if err != nil || result.(object)["requiresHostStop"] != true {
			t.Fatalf("宿主停止未获确认: %v %v", result, err)
		}
	}
	after, err := e.Status(ctx)
	if err != nil || !reflect.DeepEqual(before, after) || driver.calls != calls {
		t.Fatalf("停止确认改变了正在转发的最后有效配置: %v", err)
	}
}

func TestPluginStatusDoesNotExposeBackendTransportSecrets(t *testing.T) {
	e, _ := newTestEngine(t)
	route := testRoute("app", "site", "revision-1")
	route.BackendTransport = &BackendTransport{Key: "private-key-sentinel", Certificate: "internal-certificate"}
	e.state.Routes[routeMapKey("app", "site")] = route
	result, err := dispatch(context.Background(), e, rpcRequest{Method: "plugin.invoke", Params: json.RawMessage(`{"action":"status","arguments":{}}`)})
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(result)
	if err != nil || strings.Contains(string(body), "private-key-sentinel") || strings.Contains(string(body), "routes") {
		t.Fatalf("插件状态泄露内部路由材料: %s %v", body, err)
	}
	status, err := e.Status(context.Background())
	if err != nil || status.Routes[routeMapKey("app", "site")].BackendTransport.Key != "private-key-sentinel" {
		t.Fatal("内部控制接口无法读取既有路由")
	}
}

func TestCertificateBindingEndpointCannotReadOrModifyRoutes(t *testing.T) {
	engine, _ := newTestEngine(t)
	handler := gatewayHandler(engine, true)
	for _, method := range []string{"gateway.sync_route", "gateway.sync_routes", "gateway.status", "gateway.remove_route", "plugin.configure", "plugin.stop", "gateway.bind_certificate", "gateway.remove_certificate"} {
		input, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": method, "params": map[string]string{"unsupported": "invalid"}})
		result := httptest.NewRecorder()
		handler.ServeHTTP(result, httptest.NewRequest(http.MethodPost, "/rpc", bytes.NewReader(input)))
		if method == "gateway.bind_certificate" || method == "gateway.remove_certificate" {
			if result.Code != http.StatusOK || !strings.Contains(result.Body.String(), "GATEWAY_RPC_PARAMS_INVALID") {
				t.Fatal("证书请求没有经专用接口校验", method, result.Code)
			}
		} else if result.Code != http.StatusForbidden {
			t.Fatal("证书接口越权", method, result.Code)
		}
	}
}
