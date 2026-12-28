package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func templateMCPFixture(t *testing.T, s *Service) application.TemplateInstallInput {
	t.Helper()
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.ApplicationAssets = []domain.Object{{"id": "asset_template", "name": "示例应用", "projectId": domain.BuiltinProjectID}}
		metrics := domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmControlAvailable": true, "swarmClusterId": "cluster_example", "swarmNodeId": "node_example", "swarmVerificationStatus": "verified"}
		state.Servers = []domain.Object{{"id": "server_template", "name": "示例节点", "health": domain.Object{"metrics": metrics}}}
		state.ApplicationTemplates = []domain.Object{{"id": "template_example", "name": "示例模板", "description": "", "config": domain.Object{"runtimeKind": "swarm", "sourceConfig": domain.Object{"provider": "image", "image": "nginx:stable"}, "services": []domain.Object{{"slotKey": "main"}}, "swarmRuntime": domain.Object{"overlayNetwork": "example", "replicas": domain.Object{"main": 1}}}, "plugins": []domain.Object{{"pluginId": "iquops-deploy", "version": "1.0.0", "role": "runtime"}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return application.TemplateInstallInput{ApplicationID: "asset_template", Name: "生产", Roles: map[string]string{"runtime": "server_template"}}
}

func templateCall(input application.TemplateInstallInput, command string) Call {
	raw, _ := json.Marshal(input)
	args := map[string]string{"target": "asset_template", "template": "template_example", "input": string(raw)}
	if command == "template_install" {
		args["requestKey"] = "template-once"
	}
	return Call{command, args}
}

func TestTemplateMCPGuideDirectScopeRetryAndRevoke(t *testing.T) {
	s := testService(t)
	input := templateMCPFixture(t, s)
	permissions := []Permission{{"template_install", []string{"asset_template"}, ModeGuide}, {"template_install_preview", []string{"asset_template"}, ModeGuide}}
	client, token, err := s.grants.Add("模板安装", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, command := range []string{"template_install", "template_install_preview"} {
		if code, _ := request(s, "/call", token, templateCall(input, command)); code != 403 {
			t.Fatal("仅引导执行了业务", command, code)
		}
		completeReadOnlyGuide(t, s, token, command, "asset_template", map[string]string{"template": "template_example"})
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 || len(state.Applications) != 0 || len(state.PluginInstances) != 0 {
		t.Fatal("仅引导创建了部署或实例")
	}
	permissions[0].Mode, permissions[1].Mode = ModeDirect, ModeDirect
	permissions = append(permissions, Permission{"plugin_install", []string{"server_template"}, ModeGuide})
	rules := []Rule{{"template_install", "asset_template"}}
	if _, err = s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
		t.Fatal(err)
	}
	previewCall := templateCall(input, "template_install_preview")
	for _, command := range []string{"template_install_preview", "template_install"} {
		if code, raw := request(s, "/call", token, templateCall(input, command)); code != 409 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
			t.Fatal("服务器仅引导授权被用作安装许可", code, string(raw))
		}
	}
	permissions[2].Mode = ModeDirect
	if _, err = s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
		t.Fatal(err)
	}
	code, raw := request(s, "/call", token, previewCall)
	var preview struct{ Revision string }
	if code != 200 || json.Unmarshal(raw, &preview) != nil || preview.Revision == "" {
		t.Fatal("双授权预览失败", code, string(raw))
	}
	input.Revision = preview.Revision
	call := templateCall(input, "template_install")
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, second := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, second) {
		t.Fatal("重试未复用操作", code, string(second))
	}
	state, _ = s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || len(state.Applications) != 0 || len(state.PluginInstances) != 0 {
		t.Fatal("重试重复排队，或绕过 Worker 创建资源")
	}
	input.Name = "改变输入"
	if code, raw = request(s, "/call", token, templateCall(input, "template_install")); code != 409 || !bytes.Contains(raw, []byte("IDEMPOTENCY_KEY_CONFLICT")) {
		t.Fatal("同键不同输入未拒绝", code, string(raw))
	}
	call.Args["target"] = "asset_other"
	if code, _ = request(s, "/call", token, call); code != 403 {
		t.Fatal("应用目标越界", code)
	}
	if code, _ = request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	if code, _ = request(s, "/call", token, previewCall); code != 403 {
		t.Fatal("撤销后仍执行", code)
	}
}

func TestTemplateMCPRejectsTrailingJSONMismatchAndAdditionalServers(t *testing.T) {
	s := testService(t)
	input := templateMCPFixture(t, s)
	permissions := []Permission{{"template_install_preview", []string{"asset_template"}, ModeDirect}, {"plugin_install", []string{"server_template"}, ModeDirect}}
	_, token, err := s.grants.Add("模板输入检查", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := templateCall(input, "template_install_preview")
	call.Args["input"] += " {}"
	if code, raw := request(s, "/call", token, call); code != 409 || !bytes.Contains(raw, []byte("AUTOMATION_ARGUMENT_INVALID")) {
		t.Fatal("接受尾随 JSON", code, string(raw))
	}
	input.ApplicationID = "asset_other"
	if code, raw := request(s, "/call", token, templateCall(input, "template_install_preview")); code != 409 || !bytes.Contains(raw, []byte("AUTOMATION_TARGET_INVALID")) {
		t.Fatal("接受输入与授权应用错配", code, string(raw))
	}
	input.ApplicationID = "asset_template"
	for _, field := range []string{"role", "runtime", "slot", "binding"} {
		changed := input
		switch field {
		case "role":
			changed.Roles = map[string]string{"runtime": "server_template", "gateway": "server_other"}
		case "runtime":
			changed.RuntimeServerIDs = []string{"server_other"}
		case "slot":
			changed.SlotServers = map[string]string{"main": "server_other"}
		case "binding":
			changed.PluginBindings = []domain.Object{{"pluginId": "iquops-deploy", "serverId": "server_other"}}
		}
		if code, raw := request(s, "/call", token, templateCall(changed, "template_install_preview")); code != 409 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
			t.Fatal("接受额外服务器", field, code, string(raw))
		}
	}
}

func TestTemplateMCPServerPermissionRevocationDuringConfirmation(t *testing.T) {
	s := testService(t)
	input := templateMCPFixture(t, s)
	permissions := []Permission{{"template_install", []string{"asset_template"}, ModeDirect}, {"plugin_install", []string{"server_template"}, ModeDirect}}
	client, token, err := s.grants.Add("待确认模板", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() { code, _ := request(s, "/call", token, templateCall(input, "template_install")); done <- code }()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || !ticket.Confirm || !s.bridge.Begin(ticket.ID) {
		t.Fatal("缺少确认")
	}
	if code, _ := request(s, "/window/update", s.owner, map[string]any{"id": client.ID, "name": client.Name, "permissions": permissions[:1]}); code != 200 {
		t.Fatal(code)
	}
	if !s.bridge.Reply(ticket.ID, Response{Approved: true}) {
		t.Fatal("确认回传失败")
	}
	if code := <-done; code == 200 {
		t.Fatal("确认期间移除服务器授权后仍提交")
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 {
		t.Fatal("撤销后仍生成安装任务")
	}
}
