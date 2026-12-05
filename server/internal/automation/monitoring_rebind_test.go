package automation

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type monitoringRebindMCPExecutor struct {
	application.ServerRuntimeExecutor
	probes int
}

func (e *monitoringRebindMCPExecutor) PreviewMonitoringAgentRebind(_ context.Context, in application.ServerRuntimeExecutionInput, old string) (domain.Object, error) {
	e.probes++
	return domain.Object{"oldServerId": old, "serverId": in.Server["id"], "fingerprint": in.Server["sshHostFingerprint"], "files": "fixture", "wasRunning": true}, nil
}
func (*monitoringRebindMCPExecutor) RebindMonitoringAgent(context.Context, application.ServerRuntimeExecutionInput, domain.Object, string, func(context.Context, domain.Object) error, func(context.Context, domain.Object) error) error {
	panic("MCP 只提交 Worker，不直接执行远端")
}

func TestMonitoringRebindMCPGuideDirectScopeAndNoGuideWrites(t *testing.T) {
	s := testService(t)
	e := &monitoringRebindMCPExecutor{}
	s.runtime.ServerRuntimeExecutor = e
	if err := s.runtime.Store.MutateState(t.Context(), func(st *domain.State) error {
		st.Servers = []domain.Object{{"id": "server_a", "sshHostFingerprint": "SHA256:fixture", "secretAssetIds": []string{"ssh"}}}
		st.SecretAssets = []domain.Object{{"id": "ssh", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ssh"}}
		st.MonitoringAgents = []domain.Object{{"id": "old_agent", "serverId": "old", "status": "offline"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	_ = s.runtime.Store.UpsertSecretMaterial(t.Context(), "ssh", "fixture")
	_, token, err := s.grants.Add("监控重绑定", []Permission{{"monitoring_agent_rebind", []string{"server_a"}, ModeGuide}, {"monitoring_agent_rebind_preview", []string{"server_a"}, ModeGuide}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	direct := Call{"monitoring_agent_rebind", map[string]string{"target": "server_a", "sourceAgentId": "old_agent", "revision": "fixture", "requestKey": "one"}}
	if code, _ := request(s, "/call", token, direct); code != 403 {
		t.Fatal("仅引导执行了业务写入", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "monitoring_agent_rebind", "target": "server_a"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("引导未定位既有入口")
	}
	if code := <-done; code != 200 {
		t.Fatal("引导失败", code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 || e.probes != 0 {
		t.Fatal("引导执行了SSH预检或创建任务")
	}
	if _, err := (Call{GuideCommand, map[string]string{"action": "monitoring_agent_rebind", "target": "server_a", "revision": "injected"}}).Validate(); err == nil {
		t.Fatal("引导携带业务修订")
	}
	client, directToken, err := s.grants.Add("直接重绑定", []Permission{{"monitoring_agent_rebind", []string{"server_a"}, ModeDirect}, {"monitoring_agent_rebind_preview", []string{"server_a"}, ModeDirect}}, []Rule{{"monitoring_agent_rebind", "server_a"}})
	if err != nil {
		t.Fatal(err)
	}
	code, raw := request(s, "/call", directToken, Call{"monitoring_agent_rebind_preview", map[string]string{"target": "server_a", "sourceAgentId": "old_agent"}})
	var preview map[string]any
	if code != 200 || json.Unmarshal(raw, &preview) != nil {
		t.Fatal("授权预检失败", code, string(raw))
	}
	direct.Args["revision"] = preview["revision"].(string)
	for range 2 {
		if code, raw = request(s, "/call", directToken, direct); code != 200 {
			t.Fatal("授权提交失败", code, string(raw))
		}
	}
	state, _ = s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || len(state.OperationRuns) != 1 || state.Tasks[0].Status != "queued" {
		t.Fatal("确认或幂等任务链不完整")
	}
	direct.Args["target"] = "server_b"
	if code, _ := request(s, "/call", directToken, direct); code != 403 {
		t.Fatal("越过目标授权", code)
	}
	_ = s.grants.Remove(client.ID)
	direct.Args["target"] = "server_a"
	if code, _ := request(s, "/call", directToken, direct); code != 403 {
		t.Fatal("撤销后仍可调用", code)
	}
}
