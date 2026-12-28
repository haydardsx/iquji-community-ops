package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDesktopPreferencesWriteReadAndReset(t *testing.T) {
	api := newTestAPI(t)
	url := api.server.URL + "/desktop/preferences"
	for _, item := range []struct {
		value  string
		status int
	}{
		{`{"key":"iquops.theme","value":"dark"}`, 200},
		{`{"key":"iquops.theme","value":"<invalid>"}`, 400},
		{`{"key":"iquops.themePreset","value":"hand-drawn"}`, 200},
		{`{"key":"iquops.themePreset","value":"unknown"}`, 400},
		{`{"key":"iquops.homeLayout","value":"{\"version\":1,\"cards\":[{\"id\":\"asset.projects\",\"visible\":true,\"size\":\"medium\"}]}"}`, 200},
		{`{"key":"iquops.homeLayout","value":"{\"version\":2,\"cards":[]}"}`, 400},
		{`{"key":"unsupported","value":"dark"}`, 400},
	} {
		req, err := http.NewRequest(http.MethodPut, url, strings.NewReader(item.value))
		if err != nil {
			t.Fatal(err)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != item.status {
			t.Fatalf("状态码 %d，预期 %d", res.StatusCode, item.status)
		}
	}
	read := func() map[string]string {
		t.Helper()
		response, err := http.Get(url)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		var prefs map[string]string
		if err = json.NewDecoder(response.Body).Decode(&prefs); err != nil {
			t.Fatal(err)
		}
		return prefs
	}
	if read()["iquops.theme"] != "dark" {
		t.Fatal("无法从新客户端读取已保存的主题")
	}
	if err := api.store.FactoryReset(t.Context(), domain.State{}); err != nil {
		t.Fatal(err)
	}
	if len(read()) != 0 {
		t.Fatal("出厂重置后仍有偏好")
	}
}
