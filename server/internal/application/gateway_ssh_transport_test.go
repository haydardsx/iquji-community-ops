package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

// 模拟禁用 streamlocal、允许已授权 exec 的真实 SSH 服务。
func TestGatewayRPCFallsBackToFixedSocketWithoutExposingRequest(t *testing.T) {
	const privateMaterial = "PRIVATE-CERTIFICATE-MATERIAL"
	var commands atomic.Int32
	client, server, _ := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		commands.Add(1)
		for _, required := range []string{"curl -q ", "--noproxy '*'", "--unix-socket '/run/example-gateway.sock'", "--data-binary @-", "http://localhost/rpc"} {
			if !strings.Contains(command, required) {
				t.Error("未限定固定 RPC 命令", command)
				return "", 1
			}
		}
		if strings.Contains(command, privateMaterial) || strings.Contains(command, " --retry") || strings.Contains(command, " -L") {
			t.Error("材料进入命令或启用了不确定重试", command)
			return "", 1
		}
		body, err := io.ReadAll(input)
		if err != nil {
			t.Error(err)
			return "", 1
		}
		var request struct {
			Method string
			Params gateway.CertificateBinding
		}
		if json.Unmarshal(body, &request) != nil {
			t.Error("没有通过 stdin 收到完整 RPC 请求")
			return "", 1
		}
		if request.Method == "gateway.bind_certificate" {
			if !bytes.Contains(body, []byte(privateMaterial)) {
				t.Error("证书材料未到达 RPC stdin")
			}
			return `{"jsonrpc":"2.0","id":1,"result":{"fingerprint":"verified"}}` + "\n200", 0
		}
		recorder := httptest.NewRecorder()
		gateway.Handler(&recoveryGateway{route: gateway.RouteSpec{ID: "expected"}}).ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/rpc", bytes.NewReader(body)))
		return recorder.Body.String() + "\n200", 0
	})
	server["tinyslbSocket"] = "/run/example-gateway.sock"
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		t.Fatal(err)
	}
	status, err := provider.Status(context.Background())
	if err != nil || status.Routes["route"].ID != "expected" {
		t.Fatal("禁用转发的服务器无法回读网关", status, err)
	}
	// 原材料保持在 TLS 绑定请求体内，不能出现在 SSH exec 命令或错误信息中。
	if _, err := provider.BindCertificate(context.Background(), gateway.CertificateBinding{KeyPEM: privateMaterial}); err != nil {
		t.Fatal(err)
	}
	if commands.Load() != 2 {
		t.Fatal("一次逻辑请求被重复发送", commands.Load())
	}
}

type gatewayRoundTripFunc func(*http.Request) (*http.Response, error)

func (f gatewayRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestGatewayRPCDoesNotRetryAfterUncertainFailure(t *testing.T) {
	for _, failure := range []error{io.EOF, io.ErrUnexpectedEOF, &ssh.OpenChannelError{Reason: ssh.ConnectionFailed}} {
		var commands atomic.Int32
		client, _, _ := runtimeProbeSSH(t, func(string) (string, uint32) { commands.Add(1); return "", 1 })
		transport := newGatewaySSHTransport(client, "/run/example-gateway.sock")
		transport.direct = gatewayRoundTripFunc(func(request *http.Request) (*http.Response, error) {
			_, _ = io.Copy(io.Discard, request.Body)
			_ = request.Body.Close()
			return nil, failure
		})
		request := httptest.NewRequest(http.MethodPost, "http://unix/rpc", strings.NewReader(`{"method":"gateway.sync_route"}`))
		if _, err := transport.RoundTrip(request); !errors.Is(err, failure) || commands.Load() != 0 {
			t.Fatal("不确定失败被自动重放", failure, err, commands.Load())
		}
	}
}

func TestGatewayRPCCommandRejectsOversizedResponse(t *testing.T) {
	client, server, _ := runtimeProbeSSHWithInput(t, func(_ string, input io.Reader) (string, uint32) {
		_, _ = io.Copy(io.Discard, input)
		return strings.Repeat("x", gateway.MaxRPCBytes+1) + "\n200", 0
	})
	server["tinyslbSocket"] = "/run/example-gateway.sock"
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = provider.Status(context.Background()); err == nil {
		t.Fatal("超限响应未被拒绝")
	}
	buffer := &gatewayRPCOutput{limit: 16}
	_, _ = buffer.Write(make([]byte, 100))
	_, _ = buffer.Write(make([]byte, 100))
	if buffer.Len() != 16 || !buffer.exceeded {
		t.Fatal("响应缓冲超限")
	}
}

func TestGatewayRPCRejectsUnapprovedEndpoint(t *testing.T) {
	transport := newGatewaySSHTransport(nil, "/run/example-gateway.sock")
	request := httptest.NewRequest(http.MethodPost, "http://example.test/rpc", strings.NewReader("{}"))
	if _, err := transport.RoundTrip(request); err == nil {
		t.Fatal("RPC transport 接受了其他目标")
	}
	if _, err := remoteGatewayProvider(nil, domain.Object{"tinyslbSocket": "/run/../other.sock"}); err == nil {
		t.Fatal("RPC transport 接受了未规范化 socket")
	}
}

type recoveryGateway struct {
	gateway.GatewayProvider
	route gateway.RouteSpec
	reads atomic.Int32
}

func (g *recoveryGateway) Status(context.Context) (gateway.Status, error) {
	return gateway.Status{Routes: map[string]gateway.RouteSpec{"route": g.route}}, nil
}

func (g *recoveryGateway) SyncRoute(_ context.Context, route gateway.RouteSpec) (gateway.AppliedRevision, error) {
	g.reads.Add(1)
	return gateway.AppliedRevision{ApplicationID: route.ApplicationID, Revision: route.Revision}, nil
}
