package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"net/http"
	"testing"
)

func TestDeploymentDoesNotExposeGatewayRoutes(t *testing.T) {
	api := newTestAPI(t)
	if err := api.store.MutateState(t.Context(), func(state *domain.State) error {
		state.Applications = []domain.Object{{"id": "app_one"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, ""}, {http.MethodPut, "/one"}, {http.MethodPost, "/one/publish"}, {http.MethodPost, "/one/disable"}, {http.MethodDelete, "/one"},
	} {
		response := api.request(t, c.method, "/projects/applications/app_one/routes"+c.path, domain.Object{})
		response.Body.Close()
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("部署接口仍处理网关入口 %s %s %d", c.method, c.path, response.StatusCode)
		}
	}
}
