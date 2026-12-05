package pluginsdk

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

type testHandler struct{ calls int }

func (h *testHandler) Configure(context.Context, Object, []string) error { return nil }
func (h *testHandler) Start(context.Context) error                       { return nil }
func (h *testHandler) Stop(context.Context) error                        { return nil }
func (h *testHandler) Health(context.Context) (Object, error) {
	return Object{"status": "healthy"}, nil
}
func (h *testHandler) Invoke(_ context.Context, action string, _ Object) (Object, error) {
	h.calls++
	return Object{"action": action}, nil
}
func TestHandshakeAndDeclaredRPC(t *testing.T) {
	handler := &testHandler{}
	server := &Server{ID: "example-echo", Version: "1.0.0", Handler: handler}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, httptest.NewRequest("POST", "/rpc", strings.NewReader(`{"jsonrpc":"2.0","id":"ops","method":"plugin.handshake","params":{}}`)))
	var reply struct {
		Result struct {
			Protocol int    `json:"protocolVersion"`
			ID       string `json:"id"`
		} `json:"result"`
	}
	if json.Unmarshal(recorder.Body.Bytes(), &reply) != nil || reply.Result.Protocol != 1 || reply.Result.ID != "example-echo" {
		t.Fatalf("握手不匹配: %s", recorder.Body.String())
	}
	recorder = httptest.NewRecorder()
	server.ServeHTTP(recorder, httptest.NewRequest("POST", "/rpc", strings.NewReader(`{"jsonrpc":"2.0","id":"ops","method":"host.docker","params":{}}`)))
	if !strings.Contains(recorder.Body.String(), `"error"`) || handler.calls != 0 {
		t.Fatal("未知 RPC 被执行")
	}
}
