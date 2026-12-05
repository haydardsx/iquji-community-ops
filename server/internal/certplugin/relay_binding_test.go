package certplugin

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestRelayCertificateBindingUsesOnlyApprovedLocalSocket(t *testing.T) {
	root, err := os.MkdirTemp("", "relay-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(root)
	socket := filepath.Join(root, "gateway.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	methods := []string{}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var body struct {
			ID     string            `json:"id"`
			Method string            `json:"method"`
			Params map[string]string `json:"params"`
		}
		if json.NewDecoder(request.Body).Decode(&body) != nil {
			t.Error("无效网关RPC")
		}
		mu.Lock()
		methods = append(methods, body.Method)
		mu.Unlock()
		if body.Params["domain"] != "app.example.test" {
			t.Error("网关收到越权域名")
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": body.ID, "result": map[string]bool{"ok": true}})
	})}
	go func() { _ = server.Serve(listener) }()
	defer server.Close()
	owner, err := NewRelay(t.TempDir(), nil)
	if err != nil {
		t.Fatal(err)
	}
	peer, err := NewRelay(t.TempDir(), func() (Gateway, error) { return Gateway{Socket: socket}, nil })
	if err != nil {
		t.Fatal(err)
	}
	if err = peer.Grant(RelayGrant{OwnerID: "owner", CertificateID: "cert-one", CertificatePEM: owner.identity.CertificatePEM, Domains: []string{"app.example.test"}}); err != nil {
		t.Fatal(err)
	}
	endpoint := httptest.NewUnstartedServer(peer.Handler())
	endpoint.TLS = peer.TLSConfig()
	endpoint.StartTLS()
	defer endpoint.Close()
	target := Gateway{RelayAddress: strings.TrimPrefix(endpoint.URL, "https://"), RelayCertificatePEM: peer.identity.CertificatePEM}
	material := testMaterial(t, "app.example.test")
	binder := relayBinder{local: &fakeBinder{}, relay: owner}
	binding := Binding{ID: "cert-one", Domains: []string{"app.example.test"}, CertificatePEM: material.CertificatePEM, KeyPEM: material.KeyPEM}
	if err = binder.Bind(context.Background(), target, binding); err != nil {
		t.Fatal(err)
	}
	if err = binder.Restore(context.Background(), target, Binding{ID: binding.ID, Domains: binding.Domains, RollbackFingerprint: strings.Repeat("a", 64)}); err != nil {
		t.Fatal(err)
	}
	invalid := binding
	invalid.CertificatePEM = testMaterial(t, "other.example.test").CertificatePEM
	if err = binder.Bind(context.Background(), target, invalid); err == nil {
		t.Fatal("无效材料送入本地gateway")
	}
	mu.Lock()
	defer mu.Unlock()
	if len(methods) != 2 || methods[0] != "gateway.bind_certificate" || methods[1] != "gateway.remove_certificate" {
		t.Fatal(methods)
	}
}
