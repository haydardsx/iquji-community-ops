package httpapi

import (
	"net/http"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestOperationSectionQuerySeparatesSameServerAndApplication(t *testing.T) {
	api := newTestAPI(t)
	if err := api.store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server_example"}}
		state.Applications = []domain.Object{{"id": "application_example"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "application_example", "buildServerId": "server_example"}}
		state.GatewayRoutes = []domain.GatewayRoute{{ID: "route_example", ServerID: "server_example", GatewayRouteInput: domain.GatewayRouteInput{ApplicationID: "asset_example"}}}
		for _, run := range []domain.OperationRun{
			{ID: "runtime", Action: "install_docker_engine", TargetKind: "server", TargetID: "server_example"},
			{ID: "build", Action: "request_jenkins_release", TargetKind: "application", TargetID: "application_example"},
			{ID: "route", Action: "apply_gateway_route", TargetKind: "gateway_route", TargetID: "route_example"},
			{ID: "app_runtime", Action: "stop_application", TargetKind: "application", TargetID: "application_example"},
		} {
			run.Status, run.CreatedAt, run.UpdatedAt = "succeeded", "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"
			state.OperationRuns = append(state.OperationRuns, run)
			state.OperationLogs = append(state.OperationLogs, domain.OperationLog{ID: "log_" + run.ID, OperationRunID: run.ID, Action: run.Action, TargetKind: run.TargetKind, TargetID: run.TargetID, Status: run.Status})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ query, id string }{
		{"section=server-runtime&serverId=server_example", "runtime"},
		{"section=application-routes&assetApplicationId=asset_example&serverId=server_example", "route"},
	} {
		page := decodeTestJSON[map[string]any](t, api.request(t, http.MethodGet, "/operations/runs?"+test.query, nil))
		items := page["items"].([]any)
		if page["total"] != float64(1) || len(items) != 1 || items[0].(map[string]any)["id"] != test.id {
			t.Fatalf("区域筛选缺少预期的 %s 操作", test.id)
		}
		scope := items[0].(map[string]any)["scope"].(map[string]any)
		if scope["section"] == "" || scope["reachable"] != true {
			t.Fatal("筛选结果缺少可达区域")
		}
		activity := decodeTestJSON[map[string]any](t, api.request(t, http.MethodGet, "/operations/activity?"+test.query, nil))
		if activity["unreadCount"] != float64(1) {
			t.Fatal("筛选后的未读活动数量不正确")
		}
		audit := decodeTestJSON[map[string]any](t, api.request(t, http.MethodGet, "/logs/operations?"+test.query, nil))
		if audit["total"] != float64(1) {
			t.Fatal("筛选后的操作记录数量不正确")
		}
	}
	for _, path := range []string{"/operations/runs", "/operations/activity", "/logs/operations"} {
		for _, section := range []string{"unknown-section", "server-environments", "application-runtime"} {
			response := api.request(t, http.MethodGet, path+"?section="+section, nil)
			if response.StatusCode != http.StatusBadRequest {
				t.Fatalf("未知或已移除区域必须拒绝：%s %s %d", path, section, response.StatusCode)
			}
			_ = response.Body.Close()
		}
	}
	if err := api.store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers, state.Applications = nil, nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	activity := decodeTestJSON[map[string]any](t, api.request(t, http.MethodGet, "/operations/activity", nil))
	items := activity["items"].([]any)
	if len(items) != 4 {
		t.Fatal("删除资源后活动记录数量不正确")
	}
	for _, item := range items {
		scope := item.(map[string]any)["scope"].(map[string]any)
		reachable, exists := scope["reachable"]
		if !exists || reachable != false {
			t.Fatal("响应缺少明确的不可达状态")
		}
	}
}

func TestPluginOperationQueriesKeepInstanceAndServerBoundaries(t *testing.T) {
	api := newTestAPI(t)
	if err := api.store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server_one"}, {"id": "server_two"}}
		state.PluginInstances = []domain.Object{
			{"id": "instance_one", "serverId": "server_one", "pluginId": "iquops-health"},
			{"id": "instance_two", "serverId": "server_two", "pluginId": "iquops-health"},
			{"id": "instance_other", "serverId": "server_one", "pluginId": "iquops-frps"},
		}
		for _, instance := range state.PluginInstances {
			id, serverID := instance["id"].(string), instance["serverId"].(string)
			state.Tasks = append(state.Tasks, domain.Task{ID: id, Payload: map[string]any{"instanceId": id}})
			state.OperationRuns = append(state.OperationRuns, domain.OperationRun{ID: id, Action: "start_plugin", TargetKind: "server", TargetID: serverID, Status: "succeeded"})
			state.OperationLogs = append(state.OperationLogs, domain.OperationLog{ID: "log_" + id, OperationRunID: id, Action: "start_plugin", TargetKind: "server", TargetID: serverID, Status: "succeeded"})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		query string
		count float64
	}{
		{"navigation=plugins&pluginId=iquops-health", 2},
		{"pluginId=iquops-health&instanceId=instance_one&serverId=server_one", 1},
		{"pluginId=iquops-health&instanceId=instance_one&serverId=server_two", 0},
		{"pluginId=iquops-frps&instanceId=instance_one", 0},
		{"navigation=servers&serverId=server_one", 0},
	} {
		for _, path := range []string{"/operations/runs", "/operations/activity", "/logs/operations"} {
			page := decodeTestJSON[map[string]any](t, api.request(t, http.MethodGet, path+"?"+test.query, nil))
			count := page["total"]
			if path == "/operations/activity" {
				count = page["unreadCount"]
			}
			if count != test.count {
				t.Fatalf("插件归属筛选越界：%s?%s got=%v want=%v", path, test.query, count, test.count)
			}
		}
	}
}
