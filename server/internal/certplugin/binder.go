package certplugin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

type GatewayBinder struct{}

type relayBinder struct {
	local Binder
	relay *Relay
}

func (b relayBinder) Bind(ctx context.Context, target Gateway, binding Binding) error {
	if target.RelayAddress == "" {
		return b.local.Bind(ctx, target, binding)
	}
	for _, host := range binding.Domains {
		if err := b.relay.Call(ctx, target, "/bind", relayCall{CertificateID: binding.ID, Domain: host, CertPEM: string(binding.CertificatePEM), KeyPEM: string(binding.KeyPEM)}); err != nil {
			return err
		}
	}
	return nil
}

func (b relayBinder) Restore(ctx context.Context, target Gateway, binding Binding) error {
	if target.RelayAddress == "" {
		return b.local.Restore(ctx, target, binding)
	}
	if len(binding.CertificatePEM) != 0 {
		return b.Bind(ctx, target, binding)
	}
	for _, host := range binding.Domains {
		if err := b.relay.Call(ctx, target, "/remove", relayCall{CertificateID: binding.ID, Domain: host, Fingerprint: binding.RollbackFingerprint}); err != nil {
			return err
		}
	}
	return nil
}

func (GatewayBinder) Bind(ctx context.Context, target Gateway, b Binding) error {
	for _, host := range b.Domains {
		if err := gatewayCall(ctx, target.Socket, "gateway.bind_certificate", gateway.CertificateBinding{Domain: host, CertPEM: string(b.CertificatePEM), KeyPEM: string(b.KeyPEM)}); err != nil {
			return err
		}
	}
	return nil
}

func (g GatewayBinder) Restore(ctx context.Context, target Gateway, b Binding) error {
	if len(b.CertificatePEM) == 0 {
		if len(b.RollbackFingerprint) != 64 {
			return errors.New("CERTIFICATE_ROLLBACK_REQUIRED")
		}
		for _, host := range b.Domains {
			if err := gatewayCall(ctx, target.Socket, "gateway.remove_certificate", map[string]string{"domain": host, "fingerprint": b.RollbackFingerprint}); err != nil {
				return err
			}
		}
		return nil
	}
	return g.Bind(ctx, target, b)
}

func gatewayCall(ctx context.Context, socket, method string, params any) error {
	transport := &http.Transport{Proxy: nil, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", socket)
	}}
	defer transport.CloseIdleConnections()
	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": "cert-plugin", "method": method, "params": params})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://localhost/rpc", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := (&http.Client{Transport: transport, Timeout: 45 * time.Second}).Do(request)
	if err != nil {
		return errors.New("CERTIFICATE_GATEWAY_RPC_FAILED")
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil || response.StatusCode != http.StatusOK {
		return errors.New("CERTIFICATE_GATEWAY_RPC_FAILED")
	}
	var result struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      string          `json:"id"`
		Error   *rpcError       `json:"error"`
		Result  json.RawMessage `json:"result"`
	}
	if json.Unmarshal(data, &result) != nil || result.JSONRPC != "2.0" || result.ID != "cert-plugin" || result.Error != nil || len(result.Result) == 0 {
		return errors.New("CERTIFICATE_GATEWAY_RPC_FAILED")
	}
	return nil
}
