package automation

import (
	"context"
	"encoding/json"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
	"time"
)

func TestGatewayRouteGuideAndDirectScope(t *testing.T) {
	s := testService(t)
	if err := s.runtime.Store.MutateState(t.Context(), func(st *domain.State) error {
		st.PluginInstances = []domain.Object{{"id": "gateway_b", "serverId": "server_b", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "config": domain.Object{"driver": "traefik"}}}
		st.Servers = []domain.Object{{"id": "server_b", "tinyslbSocket": "/opt/iquops/plugins/gateway_b/rpc/plugin.sock", "health": domain.Object{"metrics": domain.Object{"ssh": true, "docker": true}}}}
		st.ApplicationAssets = []domain.Object{{"id": "app", "name": "示例应用"}}
		st.Domains = []domain.Object{{"id": "domain", "name": "www.example.test", "serverIds": []string{"server_b"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	var permissions []Permission
	var rules []Rule
	for _, name := range []string{"gateway_routes", "gateway_route_save", "gateway_route_publish", "gateway_route_delete"} {
		permissions = append(permissions, Permission{name, []string{"server_a"}, ModeGuide}, Permission{name, []string{"server_b"}, ModeDirect})
		if name != "gateway_routes" {
			rules = append(rules, Rule{name, "server_b"})
		}
	}
	_, token, err := s.grants.Add("网关入口权限", permissions, rules)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"gateway_route_save", map[string]string{"target": "server_a", "input": `{"applicationId":"app","domainIds":["domain"],"rules":[{"path":"/","pathHandling":"preserve"}],"upstreams":[{"id":"one","name":"站点","protocol":"http","address":"192.0.2.3","port":80,"weight":1}]}`, "requestKey": "save-1"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导权限可写入", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "gateway_route_save", "target": "server_a"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) || <-done != 200 {
		t.Fatal("引导未定位网关入口")
	}
	state, _ := s.runtime.Store.LoadState(ctx)
	if len(state.GatewayRoutes) != 0 {
		t.Fatal("仅引导写入草稿")
	}
	call.Args["target"] = "server_b"
	var draft domain.GatewayRoute
	for range 2 {
		code, body := request(s, "/call", token, call)
		if code != 200 || json.Unmarshal(body, &draft) != nil || draft.ID == "" {
			t.Fatal(code, string(body))
		}
	}
	state, _ = s.runtime.Store.LoadState(ctx)
	if len(state.GatewayRoutes) != 1 {
		t.Fatal("重试产生重复草稿")
	}
	for _, name := range []string{"gateway_route_publish", "gateway_route_delete"} {
		op := Call{name, map[string]string{"target": "server_c", "route": draft.ID, "requestKey": name}}
		if code, _ := request(s, "/call", token, op); code != 403 {
			t.Fatal("允许操作未获授权的服务器")
		}
		op.Args["target"] = "server_b"
		code, body := request(s, "/call", token, op)
		var result domain.OperationRun
		if code != 200 || json.Unmarshal(body, &result) != nil || result.TargetID != draft.ID {
			t.Fatal(name, code, string(body))
		}
		if _, err = s.runtime.CancelTask(ctx, result.ID); err != nil {
			t.Fatal(err)
		}
	}
}
