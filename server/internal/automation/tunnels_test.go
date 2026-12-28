package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type tunnelMCPProbe struct {
	application.ServerRuntimeExecutor
}

func (tunnelMCPProbe) ProbeServerRuntime(context.Context, application.ServerRuntimeExecutionInput) (domain.Object, error) {
	return domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false, "frpsStatus": "missing", "frps": false}}, nil
}

type tunnelMCPExecutor struct{}

func (tunnelMCPExecutor) StartFrpTunnel(context.Context, application.FrpTunnelExecutionInput) error {
	return nil
}
func (tunnelMCPExecutor) StopFrpTunnel(context.Context, application.FrpTunnelExecutionInput) error {
	return nil
}
func (tunnelMCPExecutor) CleanupFrpTunnel(context.Context, application.FrpTunnelExecutionInput) error {
	return nil
}

func TestTunnelMCPGuideDirectRelatedScopeRetryAndRevoke(t *testing.T) {
	s := testService(t)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		for {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	if err = s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers = append(state.Servers, domain.Object{"id": "server-tunnel", "name": "示例服务器", "publicHost": "203.0.113.12", "secretAssetIds": []string{"ssh-example"}})
		state.SecretAssets = append(state.SecretAssets, domain.Object{"id": "ssh-example", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ssh-example"})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err = s.runtime.Store.UpsertSecretMaterial(t.Context(), "ssh-example", "test-material"); err != nil {
		t.Fatal(err)
	}
	s.runtime.ServerRuntimeExecutor = tunnelMCPProbe{}
	s.runtime.FrpExecutor = tunnelMCPExecutor{}
	input := domain.FrpTunnelInput{Name: "示例隧道", ServerID: "server-tunnel", PrepareFrps: true, Mappings: []domain.FrpTunnelMappingInput{{Name: "local-web", TargetType: "local_service", LocalHost: "127.0.0.1", LocalPort: listener.Addr().(*net.TCPAddr).Port, FrpsProxyPort: 18081, PublicPathPrefix: "/", PublicScheme: "http", Entrypoint: "web"}}}
	raw, _ := json.Marshal(input)
	call := Call{"tunnel_create", map[string]string{"target": "server-tunnel", "input": string(raw), "requestKey": "once"}}
	permissions := []Permission{{"tunnel_create", []string{"server-tunnel"}, ModeGuide}, {"tunnel_preview", []string{"server-tunnel"}, ModeGuide}}
	client, token, err := s.grants.Add("隧道流程", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导执行了创建", code)
	}
	completeReadOnlyGuide(t, s, token, "tunnel_create", "server-tunnel", nil)
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 || len(state.FrpTunnels) != 0 {
		t.Fatal("引导写入业务")
	}
	permissions[0].Mode, permissions[1].Mode = ModeDirect, ModeDirect
	permissions = append(permissions, Permission{"plugin_install", []string{"server-tunnel"}, ModeGuide})
	rules := []Rule{{"tunnel_create", "server-tunnel"}}
	if _, err = s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
		t.Fatal(err)
	}
	if code, body := request(s, "/call", token, call); code != 409 || !bytes.Contains(body, []byte("AUTOMATION_PERMISSION_DENIED")) {
		t.Fatal("安装仅引导权限被扩张", code, string(body))
	}
	permissions[2].Mode = ModeDirect
	if _, err = s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
		t.Fatal(err)
	}
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, second := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, second) {
		t.Fatal("重试未复用任务", code, string(second))
	}
	state, _ = s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || len(state.PluginInstances) != 0 {
		t.Fatal("绕过Worker或重复任务")
	}
	input.ServerID = "server-other"
	raw, _ = json.Marshal(input)
	call.Args["input"] = string(raw)
	if code, body := request(s, "/call", token, call); code != 409 || !bytes.Contains(body, []byte("AUTOMATION_TARGET_INVALID")) {
		t.Fatal("接受隐藏目标", code, string(body))
	}
	call.Args["target"] = "server-other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("目标越界", code)
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "server-tunnel"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍可执行", code)
	}
}

type separateGatewayMCPProbe struct {
	application.ServerRuntimeExecutor
}

func (separateGatewayMCPProbe) ProbeServerRuntime(context.Context, application.ServerRuntimeExecutionInput) (domain.Object, error) {
	return domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false, "traefik": true, "traefikStatus": "running", "frpsStatus": "installed", "frps": true}}, nil
}

func TestTunnelMCPIndependentGatewayRequiresCurrentTargetAuthorization(t *testing.T) {
	s := testService(t)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		for {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	if err = s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		for _, id := range []string{"frps", "gateway"} {
			state.Servers = append(state.Servers, domain.Object{"id": id, "name": id, "publicHost": "203.0.113.12", "secretAssetIds": []string{"ssh-example"}, "health": domain.Object{"metrics": domain.Object{"ssh": true, "docker": true}}})
		}
		state.Servers[len(state.Servers)-1]["tinyslbSocket"] = "/opt/iquops/plugins/gateway_example/rpc/plugin.sock"
		state.PluginInstances = append(state.PluginInstances, domain.Object{"id": "gateway_example", "serverId": "gateway", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "permissions": []string{}})
		state.PluginInstances = append(state.PluginInstances, domain.Object{"id": "frps-example", "serverId": "frps", "pluginId": "iquops-frps", "packageId": "iquops-frps@1.0.0", "status": "running", "permissions": []string{}})
		state.Domains = append(state.Domains, domain.Object{"id": "domain-example", "name": "app.example.test", "serverIds": []string{"gateway"}})
		state.SecretAssets = append(state.SecretAssets, domain.Object{"id": "ssh-example", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ssh-example"})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err = s.runtime.Store.UpsertSecretMaterial(t.Context(), "ssh-example", "test-material"); err != nil {
		t.Fatal(err)
	}
	s.runtime.ServerRuntimeExecutor, s.runtime.FrpExecutor = separateGatewayMCPProbe{}, tunnelMCPExecutor{}
	input := domain.FrpTunnelInput{Name: "示例隧道", ServerID: "frps", GatewayServerID: "gateway", Mappings: []domain.FrpTunnelMappingInput{{Name: "local-web", TargetType: "local_service", LocalHost: "127.0.0.1", LocalPort: listener.Addr().(*net.TCPAddr).Port, FrpsProxyPort: 18081, PublicDomain: "app.example.test", PublicPathPrefix: "/", PublicScheme: "http", Entrypoint: "web"}}}
	raw, _ := json.Marshal(input)
	call := Call{"tunnel_create", map[string]string{"target": "frps", "input": string(raw), "requestKey": "gateway-once"}}
	permissions := []Permission{{"tunnel_create", []string{"frps"}, ModeDirect}}
	client, token, err := s.grants.Add("独立网关", permissions, []Rule{{"tunnel_create", "frps"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"", ModeGuide} {
		if mode == ModeGuide {
			permissions = append(permissions, Permission{"tunnel_create", []string{"gateway"}, mode})
			if _, err = s.grants.Update(client.ID, client.Name, permissions, []Rule{{"tunnel_create", "frps"}}); err != nil {
				t.Fatal(err)
			}
		}
		if code, body := request(s, "/call", token, call); code != 409 || !bytes.Contains(body, []byte("AUTOMATION_PERMISSION_DENIED")) {
			t.Fatal("网关未授权或仅引导时被写入", code, string(body))
		}
	}
	permissions = []Permission{{"tunnel_create", []string{"frps", "gateway"}, ModeDirect}}
	if _, err = s.grants.Update(client.ID, client.Name, permissions, []Rule{{"tunnel_create", "frps"}}); err != nil {
		t.Fatal(err)
	}
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	if code, body := request(s, "/call", token, call); code != 200 || !bytes.Equal(first, body) {
		t.Fatal("授权重试未复用原操作", code, string(body))
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || len(state.FrpTunnelRuns) != 1 || state.FrpTunnelRuns[0].GatewayServerID != "gateway" || state.Tasks[0].Payload["gatewayServerId"] != "gateway" {
		t.Fatal("独立网关未固定到运行和操作")
	}
	if _, err = s.grants.Update(client.ID, client.Name, []Permission{{"tunnel_create", []string{"frps"}, ModeDirect}}, []Rule{{"tunnel_create", "frps"}}); err != nil {
		t.Fatal(err)
	}
	if code, body := request(s, "/call", token, call); code != 409 || !bytes.Contains(body, []byte("AUTOMATION_PERMISSION_DENIED")) {
		t.Fatal("收回网关授权后仍可使用幂等重试", code, string(body))
	}
}
