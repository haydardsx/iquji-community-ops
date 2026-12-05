package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func completeReadOnlyGuide(t *testing.T, s *Service, token, action, target string, extra map[string]string) {
	t.Helper()
	s.bridge.lastPoll = time.Now()
	args := map[string]string{"action": action, "target": target}
	for key, value := range extra {
		args[key] = value
	}
	done := make(chan int, 1)
	go func() { code, _ := request(s, "/call", token, Call{GuideCommand, args}); done <- code }()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("仅引导未定位控件")
	}
	if code := <-done; code != 200 {
		t.Fatalf("引导响应：%d", code)
	}
}

func seedDeploymentTargets(t *testing.T, s *Service) {
	t.Helper()
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.ApplicationAssets = []domain.Object{{"id": "asset_one", "name": "应用一", "projectId": domain.BuiltinProjectID}, {"id": "asset_two", "name": "应用二", "projectId": domain.BuiltinProjectID}}
		state.Applications = []domain.Object{{"id": "dep_one", "parentApplicationId": "asset_one", "name": "应用一", "deploymentName": "production", "projectId": domain.BuiltinProjectID}, {"id": "dep_two", "parentApplicationId": "asset_two", "name": "应用二", "deploymentName": "production", "projectId": domain.BuiltinProjectID}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestDeploymentQueriesRequireExactTargetsAndGuideDoesNotWrite(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	permissions := []Permission{{"deployment_list", []string{"asset_one"}, ModeGuide}, {"deployment_get", []string{"dep_one"}, ModeGuide}}
	client, token, err := s.grants.Add("部署查询", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	for command, target := range map[string]string{"deployment_list": "asset_one", "deployment_get": "dep_one"} {
		if code, _ := request(s, "/call", token, Call{command, map[string]string{"target": target}}); code != 403 {
			t.Fatal("仅引导执行了查询", code)
		}
		completeReadOnlyGuide(t, s, token, command, target, nil)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 || len(state.Applications) != 2 {
		t.Fatal("引导修改了部署")
	}
	for index := range permissions {
		permissions[index].Mode = ModeDirect
	}
	if _, err = s.grants.Update(client.ID, client.Name, permissions, nil); err != nil {
		t.Fatal(err)
	}
	for command, target := range map[string]string{"deployment_list": "asset_one", "deployment_get": "dep_one"} {
		code, result := request(s, "/call", token, Call{command, map[string]string{"target": target}})
		if code != 200 || !bytes.Contains(result, []byte("dep_one")) || bytes.Contains(result, []byte("dep_two")) {
			t.Fatalf("查询越界：%d %s", code, result)
		}
		if code, _ = request(s, "/call", token, Call{command, map[string]string{"target": "dep_two"}}); code != 403 {
			t.Fatal("接受其他目标", code)
		}
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	if code, _ := request(s, "/call", token, Call{"deployment_get", map[string]string{"target": "dep_one"}}); code != 403 {
		t.Fatal("撤销后仍查询", code)
	}
}

func TestDeploymentAliasRequiresUniqueDeploymentAndIndependentGrant(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	permissions := []Permission{{"application_generations", []string{"asset_one"}, ModeDirect}}
	client, token, err := s.grants.Add("兼容目标", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"application_generations", map[string]string{"target": "asset_one"}}
	if code, raw := request(s, "/call", token, call); code != 409 || !bytes.Contains(raw, []byte("AUTOMATION_PERMISSION_DENIED")) {
		t.Fatal("应用权限扩大到了部署", code, string(raw))
	}
	permissions[0].Targets = append(permissions[0].Targets, "dep_one")
	if _, err = s.grants.Update(client.ID, client.Name, permissions, nil); err != nil {
		t.Fatal(err)
	}
	if code, raw := request(s, "/call", token, call); code != 200 || !bytes.Contains(raw, []byte("dep_one")) {
		t.Fatal("单部署授权后无法重试", code, string(raw))
	}
	if err = s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Applications = append(state.Applications, domain.Object{"id": "asset_one", "parentApplicationId": "asset_one", "deploymentName": "legacy", "projectId": domain.BuiltinProjectID})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if code, raw := request(s, "/call", token, call); code != 409 || !bytes.Contains(raw, []byte("DEPLOYMENT_SELECTION_REQUIRED")) {
		t.Fatal("多部署隐式选择了同 ID 的旧部署", code, string(raw))
	}
	call.Args["target"] = "dep_one"
	if code, raw := request(s, "/call", token, call); code != 200 {
		t.Fatal("明确部署 ID 被错误拒绝", code, string(raw))
	}
}

func TestAllRuntimeCommandsRejectAmbiguousLegacyTarget(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Applications = append(state.Applications, domain.Object{"id": "asset_one", "parentApplicationId": "asset_one", "projectId": domain.BuiltinProjectID})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, command := range Catalog {
		if !isDeploymentCommand(command.Name) {
			continue
		}
		rules := []Rule{}
		if command.Confirm {
			rules = append(rules, Rule{command.Name, "asset_one"})
		}
		_, token, err := s.grants.Add(command.Name, []Permission{{command.Name, []string{"asset_one"}, ModeDirect}}, rules)
		if err != nil {
			t.Fatal(err)
		}
		args := map[string]string{}
		for _, key := range command.Required {
			args[key] = "example"
		}
		args["target"] = "asset_one"
		if code, raw := request(s, "/call", token, Call{command.Name, args}); code != 409 || !bytes.Contains(raw, []byte("DEPLOYMENT_SELECTION_REQUIRED")) {
			t.Fatalf("%s 未阻断含糊目标：%d %s", command.Name, code, raw)
		}
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 {
		t.Fatal("含糊目标进入队列")
	}
}

func TestRelatedDeploymentGrantRevocationCancelsRegisteredRequest(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	permissions := []Permission{{"application_generations", []string{"asset_one", "dep_one"}, ModeDirect}}
	client, token, err := s.grants.Add("关联部署撤销", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"application_generations", map[string]string{"target": "asset_one"}}
	ctx, granted, done, err := s.register(t.Context(), token, call)
	if err != nil {
		t.Fatal(err)
	}
	defer done()
	if id, err := s.deploymentTarget(ctx, granted, call); err != nil || id != "dep_one" {
		t.Fatal(id, err)
	}
	permissions[0].Targets = []string{"asset_one"}
	if code, _ := request(s, "/window/update", s.owner, map[string]any{"id": client.ID, "name": client.Name, "permissions": permissions}); code != 200 {
		t.Fatal(code)
	}
	if err := denied(ctx); err != errPermissionDenied {
		t.Fatal("仅保留应用授权后，关联部署请求仍可继续", err)
	}
}
