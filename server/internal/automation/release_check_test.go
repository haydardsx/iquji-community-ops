package automation

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type releaseTransport func(*http.Request) (*http.Response, error)

func (f releaseTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestReleaseCheckGuideDirectScopeAndRevocation(t *testing.T) {
	s := testService(t)
	s.runtime.Version = "0.2.1"
	calls := 0
	old := http.DefaultTransport
	http.DefaultTransport = releaseTransport(func(*http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"tag_name":"v0.3.0"}`))}, nil
	})
	t.Cleanup(func() { http.DefaultTransport = old })
	_, guide, err := s.grants.Add("仅引导", []Permission{{"release_check", []string{"workspace"}, ModeGuide}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"release_check", map[string]string{"target": "workspace"}}
	if code, _ := request(s, "/call", guide, call); code != 403 {
		t.Fatal("仅引导执行了检查", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", guide, Call{GuideCommand, map[string]string{"action": "release_check", "target": "workspace"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("引导未定位")
	}
	if code := <-done; code != 200 || calls != 0 {
		t.Fatal("引导触发网络操作", code, calls)
	}
	client, token, err := s.grants.Add("检查更新", []Permission{{"release_check", []string{"workspace"}, ModeDirect}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if code, body := request(s, "/call", token, call); code != 200 || !strings.Contains(string(body), `"updateAvailable":true`) {
			t.Fatal(code, string(body))
		}
	}
	call.Args["target"] = "other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("越界被允许", code)
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "workspace"
	if code, _ := request(s, "/call", token, call); code != 403 || calls != 2 {
		t.Fatal("撤销后仍检查", code, calls)
	}
}
