package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const MaxRPCBytes = 8 << 20

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}
type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}
type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

func strictJSON(data []byte, v any) error {
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return err
	}
	var extra any
	if err := d.Decode(&extra); err != io.EOF {
		return errors.New("GATEWAY_RPC_INVALID")
	}
	return nil
}
func Handler(provider GatewayProvider) http.Handler {
	return gatewayHandler(provider, false)
}

func gatewayHandler(provider GatewayProvider, certificatesOnly bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost || r.URL.Path != "/rpc" {
			http.NotFound(w, r)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxRPCBytes))
		var req rpcRequest
		if err != nil || strictJSON(body, &req) != nil || req.JSONRPC != "2.0" || len(req.ID) == 0 {
			w.WriteHeader(400)
			_ = json.NewEncoder(w).Encode(rpcResponse{JSONRPC: "2.0", Error: &rpcError{Code: -32600, Message: "GATEWAY_RPC_INVALID"}})
			return
		}
		if certificatesOnly && req.Method != "gateway.bind_certificate" && req.Method != "gateway.remove_certificate" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		result, err := dispatch(r.Context(), provider, req)
		resp := rpcResponse{JSONRPC: "2.0", ID: req.ID, Result: result}
		if err != nil {
			resp.Result = nil
			resp.Error = &rpcError{Code: -32000, Message: err.Error()}
		}
		_ = json.NewEncoder(w).Encode(resp)
	})
}
func dispatch(ctx context.Context, p GatewayProvider, req rpcRequest) (any, error) {
	invalid := errors.New("GATEWAY_RPC_PARAMS_INVALID")
	switch req.Method {
	case "plugin.handshake":
		var v struct {
			ProtocolVersion int `json:"protocolVersion"`
		}
		if strictJSON(req.Params, &v) != nil || v.ProtocolVersion != 1 {
			return nil, errors.New("PLUGIN_PROTOCOL_UNSUPPORTED")
		}
		return object{"id": "iquops-tinyslb", "version": "1.0.0", "protocolVersion": 1}, nil
	case "plugin.configure":
		var v struct {
			Config struct {
				Driver string `json:"driver,omitempty"`
			} `json:"config"`
			Permissions []string `json:"permissions"`
		}
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		if v.Config.Driver != "" && v.Config.Driver != "traefik" {
			return nil, ErrUnsupported
		}
		return object{"configured": true}, nil
	case "plugin.start":
		return object{"started": true}, nil
	case "plugin.stop":
		// 停止由已核验业务引用的宿主完成；此处保留最后有效路由。
		return object{"stopping": true, "requiresHostStop": true}, nil
	case "plugin.health":
		status, err := p.Status(ctx)
		if err != nil {
			return nil, err
		}
		health := "healthy"
		if status.LastError != "" {
			health = "degraded"
		}
		return object{"status": health, "driver": status.Driver}, nil
	case "plugin.invoke":
		var v struct {
			Action    string         `json:"action"`
			Arguments map[string]any `json:"arguments"`
		}
		if strictJSON(req.Params, &v) != nil || v.Action != "status" || len(v.Arguments) > 0 {
			return nil, invalid
		}
		status, err := p.Status(ctx)
		if err != nil {
			return nil, err
		}
		// 插件动作面向界面与 MCP，不交付路由中的内部 mTLS 材料。
		return object{"driver": status.Driver, "applications": status.Applications, "targets": status.Targets}, nil

	case "gateway.sync_route":
		var v RouteSpec
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		return p.SyncRoute(ctx, v)
	case "gateway.sync_routes":
		var v RouteBatch
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		return p.SyncRoutes(ctx, v)
	case "gateway.bind_certificate":
		var v CertificateBinding
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		return p.BindCertificate(ctx, v)
	case "gateway.remove_route":
		var v struct {
			Key              RouteKey `json:"key"`
			ExpectedRevision string   `json:"expectedRevision"`
		}
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		return p.RemoveRoute(ctx, v.Key, v.ExpectedRevision)
	case "gateway.remove_certificate":
		var v struct {
			Domain      string `json:"domain"`
			Fingerprint string `json:"fingerprint"`
		}
		if strictJSON(req.Params, &v) != nil {
			return nil, invalid
		}
		remover, ok := p.(interface {
			RemoveCertificate(context.Context, string, string) error
		})
		if !ok {
			return nil, ErrUnsupported
		}
		return object{}, remover.RemoveCertificate(ctx, v.Domain, v.Fingerprint)
	case "gateway.health_tick":
		var v struct{}
		if strictJSON(req.Params, &v) != nil || string(req.Params) == "null" {
			return nil, invalid
		}
		// 兼容旧健康插件的调用名称，只回读状态；唯一后台节拍属于网关 Run。
		return p.Status(ctx)
	case "gateway.status":
		var v struct{}
		if strictJSON(req.Params, &v) != nil || string(req.Params) == "null" {
			return nil, invalid
		}
		return p.Status(ctx)
	case "gateway.capabilities":
		var v struct{}
		if strictJSON(req.Params, &v) != nil || string(req.Params) == "null" {
			return nil, invalid
		}
		return p.Capabilities(), nil
	default:
		return nil, ErrUnsupported
	}
}
func ServeUnix(ctx context.Context, socket string, p GatewayProvider) error {
	return serveUnixHandler(ctx, socket, Handler(p))
}

// 证书签发只需要安装和回退证书，不共享网关管理接口和路由权限。
func ServeCertificateUnix(ctx context.Context, socket string, p GatewayProvider) error {
	return serveUnixHandler(ctx, socket, gatewayHandler(p, true))
}

func serveUnixHandler(ctx context.Context, socket string, handler http.Handler) error {
	if err := os.MkdirAll(filepath.Dir(socket), 0700); err != nil {
		return err
	}
	if info, err := os.Lstat(socket); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return errors.New("GATEWAY_SOCKET_CONFLICT")
		}
		connection, e := net.DialTimeout("unix", socket, time.Second)
		if e == nil {
			_ = connection.Close()
			return errors.New("GATEWAY_ALREADY_RUNNING")
		}
		if err = os.Remove(socket); err != nil {
			return err
		}
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer listener.Close()
	defer os.Remove(socket)
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	err = server.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

type RPCClient struct{ Client *http.Client }

func NewRPCClient(socket string) *RPCClient {
	return &RPCClient{Client: &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}}
}
func (c *RPCClient) call(ctx context.Context, method string, input, output any) error {
	params, err := json.Marshal(input)
	if err != nil {
		return err
	}
	data, err := json.Marshal(rpcRequest{JSONRPC: "2.0", ID: json.RawMessage(`1`), Method: method, Params: params})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://unix/rpc", bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Client.Do(req)
	if err != nil {
		return errors.New("GATEWAY_RPC_UNAVAILABLE")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, MaxRPCBytes+1))
	if err != nil || len(body) > MaxRPCBytes {
		return errors.New("GATEWAY_RPC_RESPONSE_INVALID")
	}
	var value struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      json.RawMessage `json:"id"`
		Result  json.RawMessage `json:"result"`
		Error   *rpcError       `json:"error"`
	}
	if strictJSON(body, &value) != nil || value.JSONRPC != "2.0" || string(value.ID) != "1" || resp.StatusCode != http.StatusOK {
		return errors.New("GATEWAY_RPC_RESPONSE_INVALID")
	}
	if value.Error != nil {
		return errors.New(value.Error.Message)
	}
	return json.Unmarshal(value.Result, output)
}
func (c *RPCClient) Capabilities() Capabilities {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var result Capabilities
	if c.call(ctx, "gateway.capabilities", object{}, &result) != nil {
		return Capabilities{}
	}
	return result
}
func (c *RPCClient) SyncRoute(ctx context.Context, v RouteSpec) (out AppliedRevision, err error) {
	err = c.call(ctx, "gateway.sync_route", v, &out)
	return
}
func (c *RPCClient) SyncRoutes(ctx context.Context, v RouteBatch) (out AppliedRevision, err error) {
	err = c.call(ctx, "gateway.sync_routes", v, &out)
	return
}
func (c *RPCClient) BindCertificate(ctx context.Context, v CertificateBinding) (out CertificateStatus, err error) {
	err = c.call(ctx, "gateway.bind_certificate", v, &out)
	return
}
func (c *RPCClient) RemoveRoute(ctx context.Context, key RouteKey, revision string) (out AppliedRevision, err error) {
	err = c.call(ctx, "gateway.remove_route", map[string]any{"key": key, "expectedRevision": revision}, &out)
	return
}
func (c *RPCClient) Status(ctx context.Context) (out Status, err error) {
	err = c.call(ctx, "gateway.status", object{}, &out)
	return
}
