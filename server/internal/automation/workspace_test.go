package automation

import (
	"bytes"
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestWorkspaceCommandsRequireExactGrantAndReadBack(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	if err := s.runtime.Store.MutateState(t.Context(), func(st *domain.State) error {
		st.Servers = []domain.Object{{"id": "edge", "name": "示例节点", "publicHost": "192.0.2.1", "health": domain.Object{"metrics": domain.Object{"docker": true, "ssh": true}}}}
		st.PluginInstances = []domain.Object{{"id": "deploy_edge", "pluginId": "iquops-deploy", "serverId": "edge", "status": "running"}}
		st.Domains = []domain.Object{{"id": "site", "name": "www.example.invalid", "serverIds": []string{}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		call     Call
		readback string
	}{
		{Call{"domain_servers_set", map[string]string{"target": "site", "serverIds": `["edge"]`}}, `"serverIds":["edge"]`},
		{Call{"domain_dns_check", map[string]string{"target": "site"}}, `"publicHost":"192.0.2.1"`},
		{Call{"deployment_setup", map[string]string{"target": "dep_one", "sourceKind": "image", "runtimeKind": "swarm"}}, `"runtimeKind":"swarm"`},
		{Call{"deployment_eligibility", map[string]string{"target": "dep_one", "phase": "service", "runtimeKind": "swarm"}}, `"eligible":true`},
		{Call{"deployment_services_set", map[string]string{"target": "dep_one", "services": `[{"slotKey":"web","serviceName":"web-01","serverId":"edge"},{"serviceName":"web-02","serverId":"edge"}]`}}, `"slotKey":"slot_`},
		{Call{"deployment_runtime_set", map[string]string{"target": "dep_one", "manager": "edge", "containerConfig": `{"ports":[]}`, "swarmRuntime": `{"replicas":{"web":2}}`}}, `"replicas":{"web":2}`},
		{Call{"deployment_runtime_set", map[string]string{"target": "dep_one", "readiness": `{"path":"/health","statusCodes":[200]}`}}, `"path":"/health"`},
		{Call{"deployment_runtime_set", map[string]string{"target": "dep_one", "releaseStrategy": "continuous", "coexistenceConfirmed": "true"}}, `"releaseStrategy":"continuous"`},
		{Call{"deployment_runtime_set", map[string]string{"target": "dep_one", "releaseStrategy": "maintenance", "coexistenceConfirmed": "false", "readiness": "null"}}, `"readiness":null`},
	} {
		t.Run(tc.call.Name, func(t *testing.T) {
			name, target := tc.call.Name, tc.call.Args["target"]
			if _, _, err := s.grants.Add("缺少目标", []Permission{{name, []string{}, ModeDirect}}, nil); err == nil {
				t.Fatal("允许空目标授权")
			}
			client, token, err := s.grants.Add("定位", []Permission{{name, []string{target}, ModeGuide}}, nil)
			if err != nil {
				t.Fatal(err)
			}
			if code, _ := request(s, "/call", token, tc.call); code != 403 {
				t.Fatal("仅引导允许直调", code)
			}
			before, _ := s.runtime.Store.LoadState(t.Context())
			beforeJSON, _ := json.Marshal(before.ApplicationDeploymentConfigs)
			if code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": name, "target": "outside"}}); code != 403 {
				t.Fatal("仅引导越界", code)
			}
			completeReadOnlyGuide(t, s, token, name, target, nil)
			st, _ := s.runtime.Store.LoadState(t.Context())
			afterJSON, _ := json.Marshal(st.ApplicationDeploymentConfigs)
			if !bytes.Equal(beforeJSON, afterJSON) || name == "domain_servers_set" && !bytes.Equal(mustServerIDs(st.Domains[0]), []byte("[]")) {
				t.Fatal("引导产生写入")
			}
			var rules []Rule
			if command, _ := Lookup(name); command.Confirm {
				rules = []Rule{{name, target}}
			}
			if _, err = s.grants.Update(client.ID, client.Name, []Permission{{name, []string{target}, ModeDirect}}, rules); err != nil {
				t.Fatal(err)
			}
			if code, body := request(s, "/call", token, tc.call); code != 200 || !bytes.Contains(body, []byte(tc.readback)) {
				t.Fatal(code, string(body))
			}
			tc.call.Args["target"] = "outside"
			if code, _ := request(s, "/call", token, tc.call); code != 403 {
				t.Fatal("目标越界", code)
			}
			if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
				t.Fatal(code)
			}
			tc.call.Args["target"] = target
			if code, _ := request(s, "/call", token, tc.call); code != 403 {
				t.Fatal("撤销后仍可操作", code)
			}
		})
	}
}

func mustServerIDs(item domain.Object) []byte { b, _ := json.Marshal(item["serverIds"]); return b }

func TestDeploymentSetupSwitchRequiresSeparateServerSelection(t *testing.T) {
	s := testService(t)
	seedDeploymentTargets(t, s)
	ctx := t.Context()
	if err := s.runtime.Store.MutateState(ctx, func(st *domain.State) error {
		for _, id := range []string{"east", "west"} {
			metrics := domain.Object{"ssh": true, "docker": true, "dockerRegistryMirrors": []string{}}
			st.Servers = append(st.Servers, domain.Object{"id": id, "health": domain.Object{"metrics": metrics}})
			st.PluginInstances = append(st.PluginInstances, domain.Object{"id": "deploy_" + id, "pluginId": "iquops-deploy", "serverId": id, "status": "running"})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	const id = "dep_one"
	services := []domain.Object{
		{"slotKey": "web", "serviceName": "web-01", "serverId": "east"},
		{"slotKey": "api", "serviceName": "api-01", "serverId": "west"},
	}
	if _, err := s.runtime.UpsertApplicationConfig(ctx, id, domain.Object{
		"sourceKind": "image", "sourceConfig": domain.Object{"provider": "image", "image": "example/app:1"},
		"runtimeKind": "swarm", "deploymentManagerServerId": "east", "services": services,
		"swarmRuntime":         domain.Object{"replicas": domain.Object{"web": 2}},
		"environmentVariables": []domain.Object{{"key": "FLAG", "scope": "service", "stage": "runtime", "serviceSlotKey": "web", "plainValue": "on", "valueSource": "plain_text"}},
	}); err != nil {
		t.Fatal(err)
	}
	setup := Call{"deployment_setup", map[string]string{"target": id, "sourceKind": "image", "runtimeKind": "docker"}}
	get := Call{"deployment_get", map[string]string{"target": id}}
	release := Call{"application_release", map[string]string{"target": id, "requestKey": "switch"}}
	permissions := []Permission{{setup.Name, []string{id}, ModeGuide}, {get.Name, []string{id}, ModeDirect}}
	client, token, err := s.grants.Add("切换部署方案", permissions, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(command Call, want int) []byte {
		t.Helper()
		code, body := request(s, "/call", token, command)
		if code != want {
			t.Fatalf("%s 返回 %d，预期 %d，响应 %s", command.Name, code, want, body)
		}
		return body
	}
	completeReadOnlyGuide(t, s, token, setup.Name, id, nil)
	call(setup, 403)
	if body := call(get, 200); !bytes.Contains(body, []byte(`"runtimeKind":"swarm"`)) || !bytes.Contains(body, []byte(`"serverId":"west"`)) {
		t.Fatal("仅引导修改了部署方案或服务目标", string(body))
	}
	permissions[0].Mode = ModeDirect
	permissions = append(permissions, Permission{release.Name, []string{id}, ModeDirect})
	rules := []Rule{{setup.Name, id}, {release.Name, id}}
	if _, err := s.grants.Update(client.ID, client.Name, permissions, rules); err != nil {
		t.Fatal(err)
	}
	if body := call(setup, 200); !bytes.Contains(body, []byte(`"runtimeKind":"docker"`)) || bytes.Contains(body, []byte(`"services"`)) {
		t.Fatal("方案保存结果异常", string(body))
	}
	var saved struct {
		RuntimeKind, DeploymentManagerServerID string
		Services                               []domain.Object
	}
	if err := json.Unmarshal(call(get, 200), &saved); err != nil || saved.RuntimeKind != "docker" || saved.DeploymentManagerServerID != "" || len(saved.Services) != 2 {
		t.Fatal("未读回待选单机目标的配置", saved, err)
	}
	for i, service := range saved.Services {
		if service["serverId"] != "" || service["slotKey"] != services[i]["slotKey"] || service["serviceName"] != services[i]["serviceName"] {
			t.Fatal("切换方案时擅自选择服务器或改动服务", service)
		}
		service["serverId"] = "west"
	}
	if body := call(release, 409); !bytes.Contains(body, []byte("RELEASE_PLAN_PREVIEW_BLOCKED")) {
		t.Fatal("尚未选定单机服务器时应由发布预检阻断", string(body))
	}
	state, err := s.runtime.Store.LoadState(ctx)
	if err != nil || len(state.Tasks) != 0 || len(state.ReleasePlans) != 0 {
		t.Fatal("未指定单机服务器就创建了发布任务或计划", err)
	}
	updated, err := json.Marshal(saved.Services)
	if err != nil {
		t.Fatal(err)
	}
	set := Call{"deployment_services_set", map[string]string{"target": id, "services": string(updated)}}
	call(set, 403)
	permissions = append(permissions, Permission{set.Name, []string{id}, ModeDirect})
	if _, err := s.grants.Update(client.ID, client.Name, permissions, append(rules, Rule{set.Name, id})); err != nil {
		t.Fatal(err)
	}
	call(set, 200)
	if body := call(get, 200); bytes.Count(body, []byte(`"serverId":"west"`)) != 2 {
		t.Fatal("未读回重新绑定的服务", string(body))
	}
	call(release, 200)
	state, err = s.runtime.Store.LoadState(ctx)
	if err != nil || len(state.ReleasePlans) != 1 || len(state.Tasks) != 1 {
		t.Fatal("重新指定单机服务器后未正常排队", err)
	}
	plan := state.ReleasePlans[0]
	inputs := domain.ObjectSliceFromAny(plan["configSnapshot"])
	if plan["runtimeKind"] != "docker" || plan["deploymentManagerServerId"] != "west" ||
		len(inputs) != 1 || inputs[0]["key"] != "FLAG" || inputs[0]["serviceSlotKey"] != "web" {
		t.Fatal("发布计划未保留单机目标或服务变量引用")
	}
}
