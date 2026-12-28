package httpapi

import (
	"net/http"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Server) handleGatewayRoutes(w http.ResponseWriter, r *http.Request, serverID, rest string) {
	id, action := splitID(strings.TrimPrefix(rest, "/"))
	switch {
	case rest == "" && r.Method == http.MethodGet:
		result, err := s.runtime.GatewayRoutes(r.Context(), serverID)
		writeResult(w, r, result, err)
	case rest == "" && r.Method == http.MethodPost || id != "" && action == "" && r.Method == http.MethodPut:
		var input domain.GatewayRouteInput
		if !decodeStrict(w, r, &input) {
			return
		}
		result, err := s.runtime.SaveGatewayRoute(r.Context(), serverID, id, input)
		writeResult(w, r, result, err)
	case id != "" && (action == "publish" && r.Method == http.MethodPost || action == "" && r.Method == http.MethodDelete):
		var request struct{}
		if r.ContentLength != 0 && !decodeStrict(w, r, &request) {
			return
		}
		task, err := s.runtime.CreateGatewayRouteOperation(r.Context(), serverID, id, r.Method == http.MethodDelete)
		s.writeOperationRun(w, r, task.ID, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}
