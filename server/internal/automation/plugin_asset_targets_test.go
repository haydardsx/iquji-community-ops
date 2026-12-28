package automation

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 使用公开示例声明和实际 MCP 命令，不依赖运维私仓或预置的部署提供者。
func TestMCPPublisherRechecksInstanceAndTemplateAssetTargets(t *testing.T) {
	s := testService(t)
	input := templateMCPFixture(t, s)
	raw, err := os.ReadFile("../../../examples/plugins/deployment/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest domain.Object
	if err = json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	pkgID := domain.StringValue(manifest["id"]) + "@" + domain.StringValue(manifest["version"])
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.PluginChoices = map[string]string{"iquops-deploy": "removed"}
		state.PluginPackages = []domain.Object{{"id": pkgID, "manifest": manifest, "builtin": false, "digest": strings.Repeat("a", 64)}}
		state.PluginInstances = []domain.Object{{"id": "plugin_site", "pluginId": manifest["id"], "serverId": "server_template", "packageId": pkgID, "version": manifest["version"], "config": domain.Object{}, "permissions": manifest["permissions"], "status": "running", "hostBindings": []domain.Object{{"name": "origin", "assetKind": "application", "assetId": "asset_template", "objectId": "site"}}}}
		state.ApplicationTemplates[0]["plugins"] = []domain.Object{{"pluginId": manifest["id"], "version": manifest["version"], "role": "runtime", "action": manifest["templateAction"], "permissions": manifest["permissions"]}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	permissions := []Permission{
		{"template_install_preview", []string{"asset_template"}, ModeDirect},
		{"template_install", []string{"asset_template"}, ModeDirect},
		{"plugin_install", []string{"server_template"}, ModeDirect},
		{"plugin_asset_read", []string{"application:asset_template"}, ModeGuide},
		{"plugin_invoke", []string{"server_template"}, ModeDirect},
	}
	rules := []Rule{{"template_install", "asset_template"}, {"plugin_invoke", "server_template"}}
	client, token, err := s.grants.Add("示例发布器", permissions, rules)
	if err != nil {
		t.Fatal(err)
	}
	read := Call{"plugin_asset_read", map[string]string{"target": "application:asset_template"}}
	completeReadOnlyGuide(t, s, token, read.Name, read.Args["target"], nil)
	if code, _ := request(s, "/call", token, read); code != 403 {
		t.Fatal("引导读取了业务数据", code)
	}
	publish := func(asset string) Call {
		args, _ := json.Marshal(map[string]string{"applicationId": asset, "deploymentId": "deployment_example", "name": "示例"})
		return Call{"plugin_invoke", map[string]string{"target": "server_template", "instance": "plugin_site", "pluginAction": "publish", "arguments": string(args), "requestKey": "publish-once"}}
	}
	invoke := publish("asset_template")
	preview := templateCall(input, "template_install_preview")
	checkDenied := func(call Call) {
		t.Helper()
		if code, raw := request(s, "/call", token, call); code == 200 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
			t.Fatal("已安装实例的资产绑定绕过了授权", call.Name, code, string(raw))
		}
	}
	update := func(permissions []Permission, rules []Rule) {
		t.Helper()
		if _, err := s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
			t.Fatal(err)
		}
	}
	checkDenied(invoke)
	checkDenied(preview)
	permissions[3] = Permission{read.Name, []string{"application:other"}, ModeDirect}
	update(permissions, rules)
	checkDenied(invoke)
	checkDenied(preview)
	permissions[3] = Permission{read.Name, []string{"application:asset_template"}, ModeDirect}
	update(permissions[:4], rules[:1])
	if code, out := request(s, "/call", token, read); code != 200 || !bytes.Contains(out, []byte("asset_template")) || bytes.Contains(out, []byte("deploymentId")) {
		t.Fatal("未返回纯资产资料", code, string(out))
	}
	code, out := request(s, "/call", token, preview)
	var result struct{ Revision string }
	if code != 200 || json.Unmarshal(out, &result) != nil || result.Revision == "" {
		t.Fatal("模板预览错误", code, string(out))
	}
	input.Revision = result.Revision
	install := templateCall(input, "template_install")
	checkDenied(install)
	update(permissions, rules)
	if code, out := request(s, "/call", token, publish("other")); code == 200 || !bytes.Contains(out, []byte("PLUGIN_HOST_BINDING_DENIED")) {
		t.Fatal("动作可用参数切换未绑定的应用", code, string(out))
	}
	for _, call := range []Call{invoke, install} {
		code, first := request(s, "/call", token, call)
		if code != 200 {
			t.Fatal(call.Name, code, string(first))
		}
		code, again := request(s, "/call", token, call)
		if code != 200 || !bytes.Equal(first, again) {
			t.Fatal("重复调用没有复用操作", call.Name, code, string(again))
		}
	}
	permissions[3].Mode = ModeGuide
	update(permissions, rules)
	checkDenied(invoke)
	checkDenied(install)
	state, err := s.runtime.Store.LoadState(t.Context())
	if err != nil || len(state.Tasks) != 2 || len(state.OperationRuns) != 2 || len(state.Applications) > 0 || len(state.ReleasePlans) > 0 {
		t.Fatal("重复操作或平台替代提供者执行了业务", err)
	}
}
