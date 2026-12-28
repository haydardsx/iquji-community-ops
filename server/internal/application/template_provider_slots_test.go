package application

import (
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestProviderSlotAssignmentsRequireDeclaredRuntimeTargets(t *testing.T) {
	cfg := domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "main"}, {"slotKey": "worker"}}}
	input := TemplateInstallInput{SlotServers: map[string]string{"main": "manager", "worker": "worker"}}
	assignments, err := providerSlotAssignments(cfg, input, []string{"manager", "worker"}, "manager")
	if err != nil || assignments["main"] != "manager" || assignments["worker"] != "worker" {
		t.Fatalf("合法槽位未被接受: %#v %v", assignments, err)
	}
	for _, invalid := range []TemplateInstallInput{
		{SlotServers: map[string]string{"main": "manager", "unknown": "worker"}},
		{SlotServers: map[string]string{"main": "manager"}},
		{SlotServers: map[string]string{"main": "other", "worker": "worker"}},
	} {
		if _, err := providerSlotAssignments(cfg, invalid, []string{"manager", "worker"}, "manager"); err == nil || err.Error() != "APPLICATION_TEMPLATE_BINDING_INVALID" {
			t.Fatalf("越界或不完整槽位未拒绝: %#v %v", invalid.SlotServers, err)
		}
	}
	if _, err := providerSlotAssignments(cfg, TemplateInstallInput{}, []string{"manager", "worker"}, "manager"); err == nil {
		t.Fatal("多运行主机缺少槽位映射仍被接受")
	}
}

func TestProviderSlotAssignmentsFillDefaultRuntimeWithoutChangingOverrides(t *testing.T) {
	cfg := domain.Object{"services": []domain.Object{{"slotKey": "main"}, {"slotKey": "worker"}, {"slotKey": "sidecar"}}}
	input := TemplateInstallInput{SlotServers: map[string]string{"worker": "worker"}}
	assignments, err := providerSlotAssignments(cfg, input, []string{"manager", "worker"}, "manager")
	if err != nil || len(assignments) != 3 || assignments["main"] != "manager" || assignments["sidecar"] != "manager" || assignments["worker"] != "worker" {
		t.Fatalf("未补齐默认槽位或覆盖了显式节点: %#v %v", assignments, err)
	}
	if len(input.SlotServers) != 1 {
		t.Fatalf("槽位规划修改了原输入: %#v", input.SlotServers)
	}
	assignments["worker"] = "manager"
	if input.SlotServers["worker"] != "worker" {
		t.Fatal("槽位规划与原输入共用了映射")
	}
	assignments, err = providerSlotAssignments(cfg, TemplateInstallInput{}, []string{"manager"}, "manager")
	if err != nil || assignments != nil {
		t.Fatalf("未指定槽位时改变了旧提供者参数: %#v %v", assignments, err)
	}
	if _, err := providerSlotAssignments(cfg, input, nil, "manager"); err == nil || err.Error() != "APPLICATION_TEMPLATE_BINDING_INVALID" {
		t.Fatalf("缺少已确认运行节点仍被接受: %v", err)
	}
}

func TestProviderSlotAssignmentsNeedExplicitActionSchema(t *testing.T) {
	base := domain.Object{
		"type": "object", "required": []string{"applicationId", "deploymentId", "name"},
		"properties": domain.Object{
			"applicationId": domain.Object{"type": "string"}, "deploymentId": domain.Object{"type": "string"}, "name": domain.Object{"type": "string"},
		}, "additionalProperties": false,
	}
	rawBase, _ := json.Marshal(base)
	withSlots := domain.Object{}
	if err := json.Unmarshal(rawBase, &withSlots); err != nil {
		t.Fatal(err)
	}
	properties := objectMapFromAny(withSlots["properties"])
	properties["slotAssignments"] = domain.Object{"type": "object", "additionalProperties": domain.Object{"type": "string"}}
	withSlots["additionalProperties"] = false
	rawWithSlots, _ := json.Marshal(withSlots)
	manifest := plugins.Manifest{Actions: []plugins.Action{{ID: "publish", InputSchema: rawWithSlots}}}
	args := providerArgumentsWithSlots("app", "deployment", "名称", map[string]string{"main": "server"})
	if !providerActionSupportsSlots(manifest, "publish", args) {
		t.Fatal("显式声明 slotAssignments 后仍被拒绝")
	}
	manifest.Actions[0].InputSchema = rawBase
	if providerActionSupportsSlots(manifest, "publish", args) {
		t.Fatal("未声明 slotAssignments 的旧动作接受了新字段")
	}
	open := domain.Object{"type": "object", "additionalProperties": true}
	rawOpen, _ := json.Marshal(open)
	manifest.Actions[0].InputSchema = rawOpen
	if providerActionSupportsSlots(manifest, "publish", args) {
		t.Fatal("仅允许额外字段的旧动作被误认为显式声明槽位")
	}
}

func TestTemplateProviderFreezesAndExecutesCompleteSlotAssignments(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		template := findObject(state.ApplicationTemplates, "example-release")
		cfg := cloneObject(objectMapFromAny(findObject(state.ApplicationTemplates, "image-example")["config"]))
		cfg["services"] = []domain.Object{{"slotKey": "main"}, {"slotKey": "worker"}, {"slotKey": "sidecar"}}
		template["config"] = cfg
		state.Servers = append(state.Servers, readinessServer("server_two", domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "worker", "swarmClusterId": "cluster_one", "swarmNodeId": "node_two", "swarmVerificationStatus": "verified"}))
		pkg := findObject(state.PluginPackages, "example-publisher@1.0.0")
		manifest := objectMapFromAny(pkg["manifest"])
		for _, action := range objectSlice(manifest["actions"]) {
			if action["id"] == "publish" {
				properties := objectMapFromAny(objectMapFromAny(action["inputSchema"])["properties"])
				properties["slotAssignments"] = domain.Object{"type": "object", "additionalProperties": domain.Object{"type": "string"}}
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	input.RuntimeServerIDs = []string{"server_one", "server_two"}
	input.SlotServers = map[string]string{"worker": "server_two"}
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	task := queuePublisher(t, r, ctx, input)
	frozen := slotAssignmentMap(objectMapFromAny(task.Payload["plan"])["slotAssignments"])
	if len(frozen) != 3 || frozen["main"] != "server_one" || frozen["sidecar"] != "server_one" || frozen["worker"] != "server_two" {
		t.Fatalf("确认计划没有冻结完整槽位映射: %#v", frozen)
	}
	runTemplateExampleTask(t, ctx, r, task, "succeeded")
	if len(executor.inputs) != 2 {
		t.Fatalf("提供者调用次数错误: %d", len(executor.inputs))
	}
	actual := slotAssignmentMap(executor.inputs[1].Arguments["slotAssignments"])
	if routeRevision(actual) != routeRevision(frozen) {
		t.Fatalf("提供者收到的槽位映射与确认计划不同: %#v %#v", actual, frozen)
	}
}

func TestTemplateResumeRejectsChangedSlotAssignments(t *testing.T) {
	template := domain.Object{"id": "template", "name": "模板"}
	asset := domain.Object{"id": "asset", "projectId": "project"}
	oldInput := TemplateInstallInput{ApplicationID: "asset", Name: "生产", SlotServers: map[string]string{"main": "server-one"}}
	oldPlan := domain.Object{"runtimeKind": "swarm", "template": template, "applicationId": "asset", "projectId": "project", "name": "生产", "config": domain.Object{}, "servers": []domain.Object{{"id": "server-one"}}, "plugins": []domain.Object{}, "slotAssignments": map[string]string{"main": "server-one"}}
	state := domain.State{Tasks: []domain.Task{{ID: "task", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset", Status: "failed", Payload: domain.Object{"plan": oldPlan}}}}
	newInput := oldInput
	newInput.ResumeOperationID = "task"
	newInput.SlotServers = map[string]string{"main": "server-two"}
	if _, err := finishTemplatePlan(state, template, asset, newInput, domain.Object{}, []domain.Object{{"id": "server-two"}}, nil); err == nil || err.Error() != "APPLICATION_TEMPLATE_PREVIEW_CHANGED" {
		t.Fatalf("恢复允许替换槽位服务器: %v", err)
	}
}
