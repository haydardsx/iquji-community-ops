package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const certificateAccountFixture = `{"provider":"letsencrypt","email":"ops@example.invalid","termsAccepted":true,"eabEnabled":false}`

func TestCertificateAccountMCPGuideDirectRetryAndRevoke(t *testing.T) {
	s := testService(t)
	client, token, err := s.grants.Add("签发账户授权", []Permission{
		{"certificate_account_save", []string{"account-guide"}, ModeGuide},
		{"certificate_account_save", []string{"certificates"}, ModeDirect},
	}, []Rule{{"certificate_account_save", "certificates"}})
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"certificate_account_save", map[string]string{"target": "account-guide", "name": "测试签发账户", "config": certificateAccountFixture, "requestKey": "create-once"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("引导权限执行了账户保存", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "certificate_account_save", "target": "account-guide"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true,"executed":false}`)}) {
		t.Fatal("签发账户引导未定位控件")
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 0 {
		t.Fatal("账户引导产生了写任务")
	}
	call.Args["target"] = "certificates"
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, again := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, again) {
		t.Fatal("账户保存重试未返回同一操作", code, string(again))
	}
	state, _ = s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || state.Tasks[0].Action != "save_certificate_account" || state.Tasks[0].TargetKind != "certificate_account" || state.Tasks[0].TargetID == "certificates" {
		t.Fatal("账户创建任务身份错误或重复排队")
	}
	call.Args["target"] = "account-other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("账户授权越界", code)
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "certificates"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍接受相同重试", code)
	}
}

func TestCertificateAccountMCPReadAndDeleteExactTarget(t *testing.T) {
	s := testService(t)
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.CertificateAccounts = []domain.Object{{"id": "account-one", "name": "示例账户", "config": domain.Object{"provider": "letsencrypt"}, "hostBindings": []domain.Object{}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	_, token, err := s.grants.Add("账户查询与删除", []Permission{
		{"certificate_accounts", []string{"certificates"}, ModeDirect},
		{"certificate_account_delete", []string{"account-one"}, ModeDirect},
	}, []Rule{{"certificate_account_delete", "account-one"}})
	if err != nil {
		t.Fatal(err)
	}
	if code, body := request(s, "/call", token, Call{"certificate_accounts", map[string]string{"target": "certificates"}}); code != 200 || !bytes.Contains(body, []byte("account-one")) {
		t.Fatal("无法读取账户目录", code, string(body))
	}
	call := Call{"certificate_account_delete", map[string]string{"target": "account-other", "requestKey": "delete-once"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("删除越过精确账户范围", code)
	}
	call.Args["target"] = "account-one"
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	if code, again := request(s, "/call", token, call); code != 200 || !bytes.Equal(first, again) {
		t.Fatal("删除账户重试重复执行", code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	if len(state.Tasks) != 1 || state.Tasks[0].TargetID != "account-one" || state.Tasks[0].Action != "delete_certificate_account" {
		t.Fatal("删除目标未保留到账户任务")
	}
}

func TestCertificateAccountMCPGuideCannotCarryConfiguration(t *testing.T) {
	for _, name := range []string{"certificate_accounts", "certificate_account_save", "certificate_account_delete"} {
		client, err := makeClient("fixture", "账户权限", []Permission{{name, []string{"account-one"}, ModeGuide}}, nil)
		if err != nil {
			t.Fatal(err)
		}
		guide := Call{GuideCommand, map[string]string{"action": name, "target": "account-one"}}
		if !client.Permits(guide) || client.Permits(Call{name, map[string]string{"target": "account-one"}}) || (Client{Permissions: legacyPermissions()}).Permits(guide) {
			t.Fatal("账户新增权限或模式边界错误", name)
		}
		guide.Args["config"] = certificateAccountFixture
		if _, err := guide.Validate(); err == nil || client.Permits(guide) {
			t.Fatal("引导接受了写配置", name)
		}
		client.Permissions = nil
		delete(guide.Args, "config")
		if client.Permits(guide) {
			t.Fatal("撤销后仍接受账户引导", name)
		}
	}
}
