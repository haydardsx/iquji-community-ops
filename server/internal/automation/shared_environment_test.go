package automation

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestSharedEnvironmentGuideAndReadRespectTargetAuthorization(t *testing.T) {
	s := testService(t)
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers = []domain.Object{
			{"id": "server_a"},
			{"id": "server_b",
				"health":            domain.Object{"checkedAt": "2026-01-10T00:00:00Z", "metrics": domain.Object{"ssh": true, "docker": true, "dockerStatus": "ready"}},
				"sharedEnvironment": domain.Object{"docker": domain.Object{"kind": "ops", "installedAt": "2026-01-09T00:00:00Z"}}},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	client, token, err := s.grants.Add("共享环境", []Permission{{"server_shared_environment", []string{"server_a"}, ModeGuide}, {"server_shared_environment", []string{"server_b"}, ModeDirect}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"server_shared_environment", map[string]string{"target": "server_a"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导执行了业务读取", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "server_shared_environment", "target": "server_a"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("引导没有定位共享环境")
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "server_b"
	if code, body := request(s, "/call", token, call); code != 200 {
		t.Fatal("获准读取失败", code, string(body))
	} else if !strings.Contains(string(body), `"installationSource":{"installedAt":"2026-01-09T00:00:00Z","kind":"ops"}`) {
		t.Fatal("获准的直接读取未返回来源", string(body))
	}
	call.Args["target"] = "server_c"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("越界查询被允许", code)
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "server_b"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍可读取", code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 {
		t.Fatal("查询或引导产生了维护任务")
	}
}
