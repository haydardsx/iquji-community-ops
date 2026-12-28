package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestAdoptionMigrationKeepsOnlyScopedTargets(t *testing.T) {
	dir := t.TempDir()
	body, err := json.Marshal([]record{{
		Client: Client{ID: "client", Name: "部署助手", Permissions: []Permission{
			{"server_deployment_adopt", []string{}, ModeDirect},
			{"server_deployment_adopt", []string{"host"}, ModeGuide},
			{"server_deployments", []string{"host"}, ModeDirect},
		}, Rules: []Rule{{"server_deployment_adopt", "host"}}},
		Hash: tokenHash("demo"),
	}})
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "automation-clients.json"), body, 0600); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		grants, err := OpenGrants(dir)
		if err != nil {
			t.Fatal(err)
		}
		client, ok := grants.Auth("demo")
		if !ok || len(client.Rules) != 0 || len(client.Permissions) != 2 ||
			!client.Permits(Call{GuideCommand, map[string]string{"action": "server_deployment_adopt", "target": "host"}}) ||
			!client.Permits(Call{"server_deployments", map[string]string{"target": "host"}}) ||
			client.Permits(Call{"server_deployment_adopt", map[string]string{"target": "host"}}) {
			t.Fatal("迁移扩大了授权或移除了其他权限")
		}
	}
}

// 模拟已保存的只读预览。部署与所属应用使用不同标识，直接操作只接受后者的资产授权。
func adoptionCall(t *testing.T, s *Service) Call {
	t.Helper()
	digest := func(value any) string {
		raw, _ := json.Marshal(value)
		return tokenHash(string(raw))
	}
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		server := domain.Object{"id": "host", "publicHost": "host.example", "sshHostFingerprint": "verified", "connectionProxy": domain.Object{"mode": "direct"}}
		grant := domain.Object{"id": "instance", "packageId": "iquops-deploy@1.0.0", "permissions": []string{"deployment-adopt"}}
		item := domain.Object{
			"applicationId": "blue", "parentApplicationId": "site", "projectId": "project", "projectName": "示例项目", "applicationName": "示例网站",
			"revision": "v1", "importState": "create", "localDigest": digest([]domain.Object{nil, nil, nil, nil}),
		}
		state.DeploymentDiscoveries = []domain.Object{{"id": "host", "serverId": "host", "status": "complete", "previewId": "preview", "connection": digest(server), "instance": digest(grant), "applications": []domain.Object{item}}}
		grant["pluginId"], grant["status"], grant["serverId"] = "iquops-deploy", "running", "host"
		state.Servers, state.PluginInstances = []domain.Object{server}, []domain.Object{grant}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return Call{"server_deployment_adopt", map[string]string{
		"target": "host", "application": "blue", "projectId": "project", "projectName": "示例项目", "applicationName": "示例网站", "revision": "v1", "previewId": "preview", "requestKey": "once",
	}}
}

func TestAdoptionMCPValidatesOwnerBeforeConfirmationAndRetry(t *testing.T) {
	s := testService(t)
	call := adoptionCall(t, s)
	targets := []string{"host"}
	permissions := []Permission{{call.Name, targets, ModeGuide}, {"server_deployments", targets, ModeGuide}, {"server_deployments_refresh", targets, ModeGuide}}
	client, token, err := s.grants.Add("接管测试", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range permissions {
		actual := Call{p.Command, map[string]string{"target": "host"}}
		if p.Command == call.Name {
			actual = call
		}
		if code, _ := request(s, "/call", token, actual); code != 403 {
			t.Fatal("仅引导调用了直接操作", p.Command)
		}
		completeReadOnlyGuide(t, s, token, p.Command, "host", nil)
	}
	permissions[0].Mode = ModeDirect
	permissions[1].Mode = ModeDirect
	update := func(grants []Permission, rules []Rule) {
		t.Helper()
		if code, out := request(s, "/window/update", s.owner, map[string]any{"id": client.ID, "name": client.Name, "permissions": grants, "rules": rules}); code != 200 {
			t.Fatal("无法更新权限", code, string(out))
		}
	}
	grant := func(mode string, assets ...string) []Permission {
		return append(permissions, Permission{"plugin_asset_read", assets, mode})
	}
	for _, limited := range [][]Permission{permissions, grant(ModeGuide, "project:project", "application:site"), grant(ModeDirect, "project:project", "application:blue"), grant(ModeDirect, "application:site")} {
		update(limited, nil)
		s.bridge.lastPoll = time.Time{}
		if code, raw := request(s, "/call", token, call); code != 403 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
			t.Fatal("未授权的目标进入窗口确认", code, string(raw))
		}
	}
	allowed := grant(ModeDirect, "project:project", "application:site")
	update(allowed, nil)
	if code, raw := request(s, "/call", token, Call{"server_deployments", map[string]string{"target": "host"}}); code != 200 || !bytes.Contains(raw, []byte("preview")) {
		t.Fatal("未能读回部署预览", code, string(raw))
	}
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	for _, revoke := range []bool{false, true} {
		s.bridge.lastPoll = time.Now()
		done := make(chan int, 1)
		go func() { code, _ := request(s, "/call", token, call); done <- code }()
		ticket := s.bridge.Next(ctx)
		if ticket == nil || !ticket.Confirm || !s.bridge.Begin(ticket.ID) {
			t.Fatal("没有确认接管")
		}
		if revoke {
			update(permissions, nil)
		} else if !s.bridge.Reply(ticket.ID, Response{Approved: false}) {
			t.Fatal("无法拒绝接管")
		}
		if code := <-done; code != 403 || s.bridge.Active(ticket.ID) {
			t.Fatal("拒绝或撤销后仍然可操作", code)
		}
	}
	if state, err := s.runtime.Store.LoadState(t.Context()); err != nil || len(state.Tasks) != 0 {
		t.Fatal("引导、拒绝、撤权过程中出现写任务", err)
	}
	rules := []Rule{{call.Name, "host"}}
	update(allowed, rules)
	call.Args["target"] = "other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("允许越界接管")
	}
	call.Args["target"] = "host"
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal("完整授权未能入队", code, string(first))
	}
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.DeploymentDiscoveries = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	code, again := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, again) {
		t.Fatal("预览更新后重试丢失了原操作", code, string(again))
	}
	call.Args["application"] = "green"
	if code, raw := request(s, "/call", token, call); code != 409 || !bytes.Contains(raw, []byte("IDEMPOTENCY_KEY_CONFLICT")) {
		t.Fatal("同键变更目标没有被拒绝", code, string(raw))
	}
	call.Args["application"] = "blue"
	update(grant(ModeDirect, "project:project", "application:blue"), rules)
	if code, raw := request(s, "/call", token, call); code == 200 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
		t.Fatal("重试绕过实际资产授权", code, string(raw))
	}
	state, err := s.runtime.Store.LoadState(t.Context())
	if err != nil || len(state.Tasks) != 1 || len(state.OperationRuns) != 1 || state.Tasks[0].Status != "queued" || state.Tasks[0].Payload["parentApplicationId"] != "site" || len(state.Applications) != 0 {
		t.Fatal("任务或操作记录不唯一", err)
	}
}
