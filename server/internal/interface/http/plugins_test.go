package httpapi

import (
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

func TestPluginRoutesRegisteredAndStrict(t *testing.T) {
	dir := t.TempDir()
	store, err := sqlite.Open(t.Context(), filepath.Join(dir, "state.sqlite"), dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	handler := New(application.NewRuntime(platform.Config{StateDir: dir}, store)).Handler()
	for _, test := range []struct {
		method, path, body string
		status             int
	}{{"GET", "/platform/plugins", "", 200}, {"GET", "/platform/home/cards", "", 200}, {"GET", "/platform/plugin-instances", "", 200}, {"POST", "/servers/example/plugins/operations", `{"action":"start_plugin","extra":true}`, 400}, {"POST", "/servers/example/plugins/operations", `{"action":"start_plugin"}{}`, 400}} {
		request := httptest.NewRequest(test.method, test.path, strings.NewReader(test.body))
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != test.status {
			t.Fatalf("%s %s: %d %s", test.method, test.path, response.Code, response.Body.String())
		}
	}
}
