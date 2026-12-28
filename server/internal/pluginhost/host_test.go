package pluginhost

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestHostRejectsCrossInstanceAndRevocation(t *testing.T) {
	dir := t.TempDir()
	h := Host{PolicyPath: filepath.Join(dir, "policy.json"), DataDir: filepath.Join(dir, "data")}
	policy := Policy{InstanceID: "instance-a", PluginID: "example-plugin", Permissions: []string{"read-secret", "configure"}, Capabilities: []plugins.HostCapability{{Name: "api-token", Kind: "secret-read", Permission: "read-secret"}, {Name: "settings", Kind: "configuration", Permission: "configure", Schema: json.RawMessage(`{"type":"object","additionalProperties":false,"properties":{"enabled":{"type":"boolean"}}}`)}}, Bindings: []plugins.HostBinding{{Name: "api-token", SecretRef: "secret-example"}, {Name: "settings"}}, Secrets: map[string]string{"secret-example": "protected-value"}}
	save := func() {
		raw, _ := json.Marshal(policy)
		if err := os.WriteFile(h.PolicyPath, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	save()
	req := Request{InstanceID: "instance-a", PluginID: "example-plugin", Capability: "api-token"}
	out, err := h.Call("host.secret.read", req)
	if err != nil || out["value"] != "protected-value" {
		t.Fatal(out, err)
	}
	req.InstanceID = "instance-b"
	if _, err = h.Call("host.secret.read", req); err == nil {
		t.Fatal("跨实例读取")
	}
	req.InstanceID = "instance-a"
	if _, err = h.Call("docker.exec", req); err == nil {
		t.Fatal("通用宿主方法未阻断")
	}
	policy.Permissions = []string{"configure"}
	save()
	if _, err = h.Call("host.secret.read", req); err == nil {
		t.Fatal("撤销未生效")
	}
	req.Capability = "settings"
	req.Value = Object{"enabled": true}
	if _, err = h.Call("host.configuration.write", req); err != nil {
		t.Fatal(err)
	}
	if _, err = h.Call("host.configuration.write", req); err != nil {
		t.Fatal("幂等重试失败", err)
	}
	req.Value = Object{"path": "/etc/passwd"}
	if _, err = h.Call("host.configuration.write", req); err == nil {
		t.Fatal("越界配置")
	}
	req.Capability = "../policy"
	if _, err = h.Call("host.configuration.read", req); err == nil {
		t.Fatal("越界路径")
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestInstanceQueryChecksDockerOwnershipAndLimitsFields(t *testing.T) {
	calls := []string{}
	wrong := false
	h := Host{DockerClient: &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls = append(calls, r.URL.Path)
		raw := `[{"ID":"task-a","NodeID":"node-a","DesiredState":"running","Status":{"State":"running"}}]`
		if strings.HasPrefix(r.URL.Path, "/services/") {
			owner := "instance-a"
			if wrong {
				owner = "other"
			}
			raw = `{"ID":"service-a","Spec":{"Labels":{"iquops.plugin-instance":"` + owner + `","iquops.plugin-id":"example-plugin"},"TaskTemplate":{"ContainerSpec":{"Env":["TOKEN=never-return"],"Image":"example@sha256:fixed"}},"Mode":{"Replicated":{"Replicas":1}}}}`
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(raw))}, nil
	})}}
	policy := Policy{InstanceID: "instance-a", PluginID: "example-plugin", Resource: Object{"serviceName": "iquops-plugin-instance-a"}}
	out, err := h.instanceStatus(policy)
	if err != nil || out["serviceId"] != "service-a" || len(calls) != 2 {
		t.Fatal(out, err, calls)
	}
	raw, _ := json.Marshal(out)
	if strings.Contains(string(raw), "never-return") {
		t.Fatal("泄露Docker环境变量")
	}
	wrong = true
	if _, err = h.instanceStatus(policy); err == nil {
		t.Fatal("跨实例资源未阻断")
	}
	if len(calls) != 3 {
		t.Fatal("归属失败后仍查询任务")
	}
}

func TestBoundAssetIdentityAndRevocation(t *testing.T) {
	h := Host{PolicyPath: filepath.Join(t.TempDir(), "policy.json")}
	p := Policy{InstanceID: "one", PluginID: "example", Permissions: []string{"read"}, Capabilities: []plugins.HostCapability{{Name: "origin", Kind: "asset-read", Permission: "read"}}, Bindings: []plugins.HostBinding{{Name: "origin", AssetKind: "application", AssetID: "app", ObjectID: "release"}}, Assets: map[string]Object{"origin": {"id": "app", "name": "示例"}}}
	save := func() {
		data, _ := json.Marshal(p)
		if err := os.WriteFile(h.PolicyPath, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	save()
	request := Request{InstanceID: "one", PluginID: "example", Capability: "origin"}
	if result, err := h.Call("host.asset.read", request); err != nil || result["assetKind"] != "application" {
		t.Fatal("合法授权不可读", err)
	}
	for _, field := range []string{"instance", "asset", "permission"} {
		rejected := request
		if field == "instance" {
			rejected.InstanceID = "other"
		}
		if field == "asset" {
			rejected.Value = Object{"id": "other"}
		}
		if field == "permission" {
			p.Permissions = nil
			save()
		}
		if _, err := h.Call("host.asset.read", rejected); err == nil {
			t.Fatal("越界读取成功", field)
		}
	}
}
