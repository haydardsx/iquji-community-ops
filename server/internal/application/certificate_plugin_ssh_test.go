package application

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// SSH 使用真实传输；Docker 命令回读和证书安装由受控夹具提供。
// 证书插件及 Host/SNI/指纹探针均走实际实现，不执行旧 resolver 维护操作。
func TestCertificateRequestThroughConfirmedWorkerSSH(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	material, fingerprint, expiresAt, tlsAddress := certificateAdoptionTLSEndpoint(t)
	binder := &certificateAdoptionBinder{t: t, expected: material}
	daemon, err := certplugin.NewDaemon(ctx, t.TempDir(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer daemon.Close()
	configure, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": "configure", "method": "plugin.configure", "params": domain.Object{
		"config":      certplugin.Config{OwnerID: "plugin-cert", Provider: "letsencrypt", TermsAccepted: true, Gateways: []certplugin.Gateway{{ID: "server-cert", Socket: "/run/example-tinyslb.sock", HTTPAddress: tlsAddress, HTTPSAddress: tlsAddress}}},
		"permissions": []string{"certificate-request"},
	}})
	configured := certificateAdoptionRPC(daemon, bytes.NewReader(configure))
	if strings.Contains(configured, `"error"`) {
		t.Fatal("配置证书插件失败", configured)
	}
	// 在远端测试实例预置有效的签发结果，不连接公开 CA。
	prepared, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": "fixture", "method": "certificate.adopt", "params": domain.Object{
		"request":        domain.Object{"id": "cert-owned", "ownerId": "plugin-cert", "domains": []string{"app.example.test"}, "gatewayIds": []string{"server-cert"}, "challengeType": "http-01"},
		"certificatePEM": string(material.CertificatePEM), "keyPEM": string(material.KeyPEM),
	}})
	if result := certificateAdoptionRPC(daemon, bytes.NewReader(prepared)); strings.Contains(result, `"error"`) {
		t.Fatal("准备测试证书失败", result)
	}
	var unavailable atomic.Bool
	unavailable.Store(true)
	var requests atomic.Int32
	_, server, sshKey := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		switch {
		case strings.HasPrefix(command, "curl -q --silent --show-error --noproxy '*'"):
			data, readErr := io.ReadAll(input)
			if readErr != nil {
				return "", 1
			}
			var rpc struct {
				ID     json.RawMessage `json:"id"`
				Method string          `json:"method"`
			}
			if json.Unmarshal(data, &rpc) != nil || rpc.Method != "gateway.status" {
				return "", 1
			}
			if unavailable.Load() {
				return "", 1
			}
			response, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": rpc.ID, "result": domain.Object{"driver": "traefik", "applications": domain.Object{}, "routes": domain.Object{}, "targets": domain.Object{}, "lastError": ""}})
			return string(response) + "\n200", 0
		case strings.HasPrefix(command, "docker container inspect --format '{{json .Config.Labels}}'"):
			return `{"iquops.owner":"iquops","iquops.plugin-instance":"plugin-cert","iquops.plugin-id":"iquops-cert"}`, 0
		case strings.HasPrefix(command, "curl --fail --silent --show-error --max-time 10 --unix-socket "):
			data, readErr := io.ReadAll(input)
			if readErr != nil {
				return "", 1
			}
			var rpc struct{ Method string }
			if json.Unmarshal(data, &rpc) != nil {
				return "", 1
			}
			if rpc.Method == "certificate.adopt" {
				t.Error("签发时不得尝试导入旧证书")
				return "", 1
			}
			if rpc.Method == "certificate.request" {
				requests.Add(1)
			}
			return certificateAdoptionRPC(daemon, bytes.NewReader(data)), 0
		default:
			t.Error("签发不得读取历史证书或执行额外远端变更", command)
			return "", 1
		}
	})
	server["id"], server["secretAssetIds"] = "server-cert", []string{"ssh-asset"}
	gateway := domain.Object{"id": "gateway-cert", "pluginId": "iquops-tinyslb", "serverId": "server-cert", "packageId": "iquops-tinyslb@1.0.0", "version": "1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "config": domain.Object{"driver": "traefik"}}
	server["tinyslbSocket"] = pluginRemoteRoot(gateway) + "/rpc/plugin.sock"
	if err = store.MutateStateWithSecretMaterials(ctx, map[string]string{"ssh-material": sshKey}, func(state *domain.State) error {
		state.Servers = []domain.Object{server}
		state.SecretAssets = []domain.Object{{"id": "ssh-asset", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ssh-material"}}
		state.PluginInstances = []domain.Object{{"id": "plugin-cert", "pluginId": "iquops-cert", "serverId": "server-cert", "packageId": "iquops-cert@1.0.0", "version": "1.0.0", "status": "running", "permissions": []string{"certificate-request"}, "config": domain.Object{"provider": "letsencrypt", "termsAccepted": true}}, gateway}
		state.Domains = []domain.Object{{"id": "domain", "name": "app.example.test", "serverIds": []string{"server-cert"}}}
		state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
		state.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"server-cert"}}}
		state.Certificates = []domain.Object{{"id": "cert-owned", "issuer": "acme", "challengeType": "http-01", "status": "pending", "resolverId": "resolver", "domains": []string{"app.example.test"}, "signingPluginInstanceId": "plugin-cert"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	run := func() domain.OperationRun {
		t.Helper()
		task, createErr := runtime.RequestPluginOperation(ctx, "server-cert", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-cert", PluginAction: "request", Arguments: domain.Object{"certificateId": "cert-owned"}})
		if createErr != nil || task.Status != "pending_confirmation" {
			t.Fatal("签发须走确认管线", createErr)
		}
		if _, confirmErr := runtime.ConfirmTask(ctx, task.ID); confirmErr != nil {
			t.Fatal(confirmErr)
		}
		if result, runErr := runtime.RunWorkerOnce(ctx); runErr != nil || result.Processed != 1 {
			t.Fatal("Worker 未完成证书任务", result, runErr)
		}
		state, loadErr := store.LoadState(ctx)
		if loadErr != nil {
			t.Fatal(loadErr)
		}
		for _, operation := range state.OperationRuns {
			if operation.ID == task.ID {
				return operation
			}
		}
		t.Fatal("缺少 OperationRun")
		return domain.OperationRun{}
	}
	blocked := run()
	if blocked.Status != "failed" || blocked.ErrorCode != "CERTIFICATE_GATEWAY_UNAVAILABLE" || requests.Load() != 0 {
		t.Fatal("确认后网关失联必须阻止签发", blocked.Status, blocked.ErrorCode, requests.Load())
	}
	unavailable.Store(false)
	completed := run()
	if completed.Status != "succeeded" || requests.Load() != 1 || binder.binds.Load() != 1 {
		t.Fatal("签发未完成", completed.Status, completed.ErrorCode, requests.Load(), binder.binds.Load())
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	certificate := findObject(state.Certificates, "cert-owned")
	if certificate["signingOwnerId"] != "plugin-cert" || certificate["fingerprint"] != fingerprint || certificate["status"] != "valid" || certificate["caProvider"] != "letsencrypt" || certificate["expiresAt"] != expiresAt {
		t.Fatal("证书事实未与实际入口一致", certificate)
	}
	stateJSON, _ := json.Marshal(state)
	if bytes.Contains(stateJSON, []byte("PRIVATE KEY")) || bytes.Contains(stateJSON, material.CertificatePEM) || bytes.Contains(stateJSON, []byte(base64.StdEncoding.EncodeToString(material.KeyPEM))) {
		t.Fatal("证书材料不得进入资产、任务或 OperationRun")
	}
	// 重试仍由同一实例签发。
	if retried := run(); retried.Status != "succeeded" || requests.Load() != 2 || binder.binds.Load() != 1 {
		t.Fatal("签发重试必须幂等", retried.Status, retried.ErrorCode)
	}
}

type certificateAdoptionBinder struct {
	t        *testing.T
	expected certplugin.Material
	binds    atomic.Int32
}

func (b *certificateAdoptionBinder) Bind(_ context.Context, g certplugin.Gateway, value certplugin.Binding) error {
	if g.ID != "server-cert" || value.ID != "cert-owned" || !bytes.Equal(value.CertificatePEM, b.expected.CertificatePEM) || !bytes.Equal(value.KeyPEM, b.expected.KeyPEM) {
		b.t.Error("SSH 接管必须保持原材料和目标")
	}
	b.binds.Add(1)
	return nil
}

func (b *certificateAdoptionBinder) Restore(context.Context, certplugin.Gateway, certplugin.Binding) error {
	b.t.Error("成功接管不应回退")
	return nil
}

func certificateAdoptionRPC(daemon *certplugin.Daemon, body io.Reader) string {
	response := httptest.NewRecorder()
	daemon.RPCHandler().ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/rpc", body))
	return response.Body.String()
}

func certificateAdoptionTLSEndpoint(t *testing.T) (certplugin.Material, string, string, string) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	leaf := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"app.example.test"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(90 * 24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, leaf, leaf, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	encodedKey, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	material := certplugin.Material{CertificatePEM: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), KeyPEM: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: encodedKey})}
	pair, err := tls.X509KeyPair(material.CertificatePEM, material.KeyPEM)
	if err != nil {
		t.Fatal(err)
	}
	endpoint := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) }))
	endpoint.TLS = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}
	endpoint.StartTLS()
	t.Cleanup(endpoint.Close)
	sum := sha256.Sum256(der)
	return material, hex.EncodeToString(sum[:]), leaf.NotAfter.UTC().Format(time.RFC3339), strings.TrimPrefix(endpoint.URL, "https://")
}
