package releasecheck

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestStableReleaseComparisonAndTrustedDestination(t *testing.T) {
	for _, test := range []struct {
		current, tag string
		update       bool
	}{
		{"0.2.1", "v0.3.0", true}, {"0.3.0", "v0.3.0", false},
		{"0.10.0", "v0.9.9", false}, {"0.3.0-rc.1", "v0.3.0", true},
		{"0.3.0+build.1", "v0.3.0", false},
	} {
		client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			if r.URL.String() != latestURL || r.Header.Get("Authorization") != "" || r.Body != nil {
				t.Fatal("检查携带了非公开信息或访问非官方源")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"tag_name":"` + test.tag + `","html_url":"https://malicious.example/download"}`))}, nil
		})}
		got, err := check(t.Context(), client, test.current)
		if err != nil || got.UpdateAvailable != test.update || got.ReleaseURL != releasesURL+test.tag {
			t.Fatalf("版本判断或下载地址错误: %+v %v", got, err)
		}
	}
}

func TestRejectUnpublishedInvalidAndLimitedResponses(t *testing.T) {
	for _, body := range []string{
		`{"tag_name":"v0.3.0","draft":true}`, `{"tag_name":"v0.3.0","prerelease":true}`,
		`{"tag_name":"v0.3.0-beta"}`, `{"tag_name":"../../redirect"}`, `{"tag_name":"v00.3.0"}`,
		`{"tag_name":"v0.3.0"} trailing`, strings.Repeat(" ", (1<<20)+1),
	} {
		client := &http.Client{Transport: transport(func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}
		if _, err := check(t.Context(), client, "0.2.1"); err == nil || err.Error() != "RELEASE_RESPONSE_INVALID" {
			t.Fatal("未拒绝不可信发行信息", err)
		}
	}
	client := &http.Client{Transport: transport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader(""))}, nil
	})}
	if _, err := check(t.Context(), client, "0.2.1"); err == nil || err.Error() != "RELEASE_CHECK_RATE_LIMITED" {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := Check(ctx, "0.2.1"); err == nil {
		t.Fatal("取消后仍进行检查")
	}
}
