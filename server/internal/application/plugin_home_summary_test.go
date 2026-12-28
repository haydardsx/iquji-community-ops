package application

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type fakeReadOnlyPluginSummaryExecutor struct {
	result domain.Object
	inputs []PluginExecutionInput
}

func (e *fakeReadOnlyPluginSummaryExecutor) Execute(context.Context, PluginExecutionInput) (domain.Object, error) {
	return nil, errors.New("不应走写操作执行器")
}

func (e *fakeReadOnlyPluginSummaryExecutor) ExecuteReadOnlyPluginAction(_ context.Context, input PluginExecutionInput) (domain.Object, error) {
	e.inputs = append(e.inputs, input)
	return e.result, nil
}

func TestPluginHomeSummarySchemaRejectsInvalidPluginData(t *testing.T) {
	valid := domain.Object{
		"status":  "ready",
		"summary": "摘要",
		"metric":  domain.Object{"value": "3", "label": "节点"},
		"visual":  domain.Object{"kind": "progress", "value": 3, "max": 4, "label": "在线节点"},
		"target":  domain.Object{"kind": "workspace"},
		"items":   []domain.Object{{"id": "node-one", "label": "节点一", "secondary": "运行中"}},
	}
	if err := plugins.ValidateValue(pluginHomeSummarySchema, valid); err != nil {
		t.Fatalf("合法首页摘要未通过 schema: %v", err)
	}
	for _, result := range []domain.Object{
		{"status": "success"},
		{"status": "ready", "privateData": "不可暴露"},
		{"status": "ready", "metric": domain.Object{"value": "3"}},
	} {
		if err := plugins.ValidateValue(pluginHomeSummarySchema, result); err == nil {
			t.Fatalf("非法首页摘要通过 schema: %#v", result)
		}
	}
}

func TestPluginHomeCardOmitsOptionalSummaryWhenUnavailable(t *testing.T) {
	card := pluginHomeCardObject(plugins.Manifest{ID: "example-echo"}, plugins.HomeCard{ID: "summary", Title: "摘要", DefaultSize: "small"}, domain.Object{
		"status": "ready",
		"metric": domain.Object{"value": "0", "label": ""},
		"items":  []domain.Object{},
		"target": pluginHomeTarget("example-echo", ""),
	})
	if _, ok := card["summary"]; ok {
		t.Fatalf("空摘要应省略，而不是序列化为 null: %#v", card)
	}
}

func TestPluginHomeSummaryOptionalFieldsAndItemLimit(t *testing.T) {
	items := []domain.Object{}
	for i := range 5 {
		items = append(items, domain.Object{"id": strconv.Itoa(i), "label": "示例"})
	}
	first := domain.Object{"_instanceId": "first", "status": "ready", "items": items, "target": pluginHomeTarget("example", "first"), "metric": domain.Object{"value": "3", "label": "节点"}}
	second := domain.Object{"_instanceId": "second", "status": "error", "items": items, "target": pluginHomeTarget("example", "second"), "metric": domain.Object{"value": "4", "label": "节点"}, "visual": domain.Object{"kind": "bars", "points": []int{2, 4}}}
	merge := func(summaries ...domain.Object) domain.Object {
		data := mergePluginHomeCardSummaries("example", summaries, summaries, 0)
		return pluginHomeCardObject(plugins.Manifest{ID: "example"}, plugins.HomeCard{ID: "summary", DefaultSize: "large", AllowedSizes: []string{"large"}}, data)
	}
	card := merge(first)
	if _, ok := card["visual"]; ok {
		t.Fatalf("不应发送空图表: %#v", card)
	}
	for _, entry := range objectSlice(card["items"]) {
		for _, key := range []string{"secondary", "status"} {
			if _, ok := entry[key]; ok {
				t.Fatalf("缺省字段不应序列化为 null: %#v", entry)
			}
		}
	}
	card = merge(first, second)
	if len(objectSlice(card["items"])) != 5 || card["status"] != "error" || objectMapFromAny(card["metric"])["value"] != "7" || objectMapFromAny(card["visual"])["kind"] != "bars" || !slices.Equal(objectStringSlice(card["allowedSizes"]), []string{"large"}) {
		t.Fatalf("条数上限丢失后续实例的状态、指标或图表: %#v", card)
	}
}

func TestPluginHomeSummaryVisualValidation(t *testing.T) {
	for _, visual := range []domain.Object{
		{"kind": "sparkline", "points": []float64{0.3, -0.8, 0}},
		{"kind": "bars", "points": []int{0, 0, 2}},
		{"kind": "progress", "value": 0, "max": 1},
	} {
		if err := plugins.ValidateValue(pluginHomeSummarySchema, domain.Object{"status": "ready", "target": domain.Object{"kind": "workspace"}, "visual": visual}); err != nil {
			t.Fatalf("合法图表未通过校验: %#v", visual)
		}
	}
	for _, visual := range []domain.Object{
		{}, {"kind": "bars", "points": []int{-1}},
		{"kind": "sparkline", "points": []int{1}},
		{"kind": "sparkline", "points": make([]int, 25)},
		{"kind": "progress", "value": 1, "max": 0},
		{"kind": "progress", "value": 1, "max": 2, "url": "https://example.org"},
	} {
		if err := plugins.ValidateValue(pluginHomeSummarySchema, domain.Object{"status": "ready", "target": domain.Object{"kind": "workspace"}, "visual": visual}); err == nil {
			t.Fatalf("无效图表通过了校验: %#v", visual)
		}
	}
}

func TestPluginHomeBuiltinCards(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "host", "name": "示例节点"}}
		state.Projects = []domain.Object{{"id": "project", "name": "示例项目"}}
		state.ApplicationAssets = []domain.Object{{"id": "app", "projectId": "project", "name": "应用"}}
		state.Applications = []domain.Object{
			{"id": "web", "status": "running", "projectId": "project", "parentApplicationId": "app", "name": "应用", "deploymentName": "线上"},
			{"id": "dev", "status": "failed", "projectId": "project", "parentApplicationId": "app", "name": "应用", "deploymentName": "开发"},
		}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "web", "deploymentManagerServerId": "host"}, {"applicationId": "dev", "deploymentManagerServerId": "host"}}
		state.FrpTunnels = []domain.FrpTunnel{{ID: "tunnel", ServerID: "host", Name: "示例隧道"}}
		state.FrpTunnelRuns = []domain.FrpTunnelRun{{ID: "run", TunnelID: "tunnel", ServerID: "host", Status: frpTunnelStatusRunning}}
		state.PluginInstances = []domain.Object{}
		for _, id := range []string{"iquops-deploy", "iquops-health", "iquops-frps"} {
			state.PluginInstances = append(state.PluginInstances, domain.Object{"id": id, "pluginId": id, "serverId": "host", "status": "running", "permissions": []string{}})
		}
		for i := range 6 {
			status := "running"
			if i == 5 {
				status = "failed"
			}
			state.PluginInstances = append(state.PluginInstances, domain.Object{"id": "gateway-" + strconv.Itoa(i), "serverId": "host", "pluginId": "iquops-tinyslb", "permissions": []string{}, "status": status})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	result, err := runtime.PluginHomeCards(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cards := map[string]domain.Object{}
	for _, card := range objectSlice(result["items"]) {
		cards[stringValue(card["pluginId"])] = card
	}
	health := cards["iquops-health"]
	if health["defaultSize"] != "large" || !slices.Equal(objectStringSlice(health["allowedSizes"]), []string{"large"}) {
		t.Fatalf("健康卡未声明固定大卡: %#v", health)
	}
	gateway := cards["iquops-tinyslb"]
	visual := objectMapFromAny(gateway["visual"])
	if gateway["status"] != "error" || len(objectSlice(gateway["items"])) != 5 || visual["value"] != 5 || visual["max"] != 6 {
		t.Fatalf("网关展示上限影响了实际计数: %#v", gateway)
	}
	instances := objectSlice(gateway["items"])
	if instances[0]["id"] != "gateway-5" || instances[1]["id"] != "gateway-0" || instances[4]["id"] != "gateway-3" {
		t.Fatalf("异常实例应优先显示，同状态实例应保留原顺序: %#v", instances)
	}
	deploy := cards["iquops-deploy"]
	rows := objectSlice(deploy["items"])
	if len(rows) != 2 || rows[0]["id"] != "dev" || rows[1]["id"] != "web" || objectMapFromAny(objectMapFromAny(rows[0]["target"])["search"])["deploymentId"] != "dev" || deploy["status"] != "error" {
		t.Fatalf("同项目多部署丢失了部署身份: %#v", deploy)
	}
	tunnel := cards["iquops-frps"]
	if objectMapFromAny(tunnel["visual"])["value"] != 1 || objectMapFromAny(objectMapFromAny(objectSlice(tunnel["items"])[0]["target"])["search"])["tunnelId"] != "tunnel" {
		t.Fatalf("隧道状态或跳转错误: %#v", tunnel)
	}
	cert := cards["iquops-cert"]
	if cert != nil {
		t.Fatalf("空插件不能显示运行数据: %#v", cert)
	}
}

func TestPluginHomeReleaseTrend(t *testing.T) {
	now := time.Date(2026, 1, 9, 12, 0, 0, 0, time.UTC)
	fact := func(action, status string, hours int) domain.OperationRun {
		return domain.OperationRun{Action: action, Status: status, UpdatedAt: now.Add(-time.Duration(hours) * time.Hour).Format(time.RFC3339)}
	}
	if successfulReleases(nil, now) != nil {
		t.Fatal("没有发布记录时不应生成折线")
	}
	points := successfulReleases([]domain.OperationRun{
		fact("request_jenkins_release", "succeeded", 167),
		fact("deploy_application", "succeeded", 24),
		fact("deploy_application", "succeeded", 8),
		fact("deploy_application", "succeeded", 0),
		fact("deploy_application", "failed", 0),
		fact("deploy_application", "succeeded", 168),
		fact("deploy_application", "succeeded", -1),
		fact("restart_application", "succeeded", 1),
	}, now)
	if !slices.Equal(points, []int{1, 0, 0, 0, 0, 1, 2}) {
		t.Fatalf("成功发布计数或时间区间错误: %v", points)
	}
}

func TestHomeResourcesScopedToAuthorizedServers(t *testing.T) {
	s := domain.State{Servers: []domain.Object{{"id": "one"}, {"id": "two"}}}
	summary := scopedHealthSummary(s, []domain.Object{{"serverId": "one", "status": "running"}, {"serverId": "two", "status": "stopped"}})
	resources := objectSlice(summary["resources"])
	if len(resources) != 1 || resources[0]["serverId"] != "one" {
		t.Fatal("跨服务器采样")
	}
	sample := domain.Object{"serverId": "one", "serverName": "示例", "agentStatus": "online", "sampleStatus": "fresh", "cpuPercent": 0, "networkReceivedBytes": 1}
	value := domain.Object{"status": "ready", "target": domain.Object{"kind": "workspace"}, "resources": []domain.Object{sample}}
	if err := plugins.ValidateValue(pluginHomeSummarySchema, value); err != nil {
		t.Fatal(err)
	}
	sample["instanceId"] = "other"
	if plugins.ValidateValue(pluginHomeSummarySchema, value) == nil {
		t.Fatal("实例可以自行指定组合卡片的跳转目标")
	}
	delete(sample, "instanceId")
	sample["cpuPercent"] = 101
	if plugins.ValidateValue(pluginHomeSummarySchema, value) == nil {
		t.Fatal("越界值进入组合图表")
	}
}
