package automation

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func TestCertificateHandoverMCPGuideAndDirectExactTarget(t *testing.T) {
	s := testService(t)
	_, token, err := s.grants.Add("网关接管授权", []Permission{{"certificate_handover", []string{"server-guide"}, ModeGuide}, {"certificate_handover", []string{"server-direct"}, ModeDirect}}, []Rule{{"certificate_handover", "server-direct"}})
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"certificate_handover", map[string]string{"target": "server-guide", "pluginInstanceId": "instance-one", "revision": "approved-revision", "requestKey": "once"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导权限执行了变更", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "certificate_handover", "target": "server-guide"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true,"executed":false}`)}) {
		t.Fatal("引导未定位已授权服务器")
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 {
		t.Fatal("引导产生了变更任务")
	}
	call.Args["target"] = "server-other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("直接授权越界", code)
	}
	call.Args["target"] = "server-direct"
	if code, body := request(s, "/call", token, call); code != 409 {
		t.Fatal("获准目标没有进入资源预检", code, string(body))
	}
	if _, err := (Call{GuideCommand, map[string]string{"action": "certificate_handover", "target": "server-guide", "revision": "forged"}}).Validate(); err == nil {
		t.Fatal("引导传入了变更修订")
	}
}
