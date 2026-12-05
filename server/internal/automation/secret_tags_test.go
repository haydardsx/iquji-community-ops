package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
	"time"
)

func TestSecretTagMCPGuideDirectRetryAndRevoke(t *testing.T) {
	s := testService(t)
	client, token, err := s.grants.Add("标签授权", []Permission{{"secret_tag_save", []string{"tag-git"}, ModeGuide}, {"secret_tag_save", []string{"secrets"}, ModeDirect}}, []Rule{{"secret_tag_save", "secrets"}})
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"secret_tag_save", map[string]string{"target": "tag-git", "name": "新标签", "requestKey": "once"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("引导权限执行了写操作", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "secret_tag_save", "target": "tag-git"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("未定位标签控件")
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	for _, task := range state.Tasks {
		if task.Action == string(domain.TaskActionSaveSecretTag) {
			t.Fatal("引导创建了写任务")
		}
	}
	call.Args["target"] = "secrets"
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, again := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, again) {
		t.Fatal("幂等重试失败", code, string(again))
	}
	call.Args["target"] = "tag-ssh"
	if code, _ = request(s, "/call", token, call); code != 403 {
		t.Fatal("目标越界", code)
	}
	if code, _ = request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "secrets"
	if code, _ = request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍执行", code)
	}
}
