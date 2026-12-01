package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"net/http"
)

func (s *Server) handleDeploymentDiscovery(w http.ResponseWriter, r *http.Request, id, rest string) {
	if (r.Method != http.MethodGet || r.Header.Get("Origin") != "") && !terminalOrigin(r) {
		writeError(w, r, http.StatusForbidden, "SERVER_CONNECTION_ORIGIN_DENIED")
		return
	}
	switch {
	case rest == "deployments" && r.Method == http.MethodGet:
		value, err := s.runtime.DeploymentDiscovery(r.Context(), id)
		writeResult(w, r, value, err)
	case rest == "deployments/refresh" && r.Method == http.MethodPost:
		value, err := s.runtime.RefreshDeploymentDiscovery(r.Context(), id)
		writeResult(w, r, value, err)
	case rest == "deployments/adopt" && r.Method == http.MethodPost:
		var input application.AdoptDeploymentInput
		if !decodeStrict(w, r, &input) {
			return
		}
		task, err := s.runtime.CreateDeploymentAdoption(r.Context(), id, input)
		s.writeOperationRun(w, r, task.ID, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}
