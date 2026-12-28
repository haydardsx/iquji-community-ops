package httpapi

import (
	"net/http"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Server) registerDeploymentRoutes() {
	s.mux.HandleFunc("/deployments", s.handleDeployments)
	s.mux.HandleFunc("GET /deployments/project-workspace", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.Workspace(r.Context(), r.URL.Query().Get("projectId"), "")
		writeResult(w, r, value, err)
	})
	s.mux.HandleFunc("/deployments/", s.handleDeployment)
}

func (s *Server) handleDeployments(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		value, err := s.runtime.Deployments(r.Context(), r.URL.Query().Get("applicationId"), r.URL.Query().Get("projectId"))
		writeResult(w, r, value, err)
	case http.MethodPost:
		var input domain.Object
		if !decodeStrict(w, r, &input) {
			return
		}
		value, err := s.runtime.CreateDeployment(r.Context(), domain.StringValue(input["applicationId"]), input)
		writeResult(w, r, value, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}

func (s *Server) handleDeployment(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.Trim(strings.TrimPrefix(r.URL.Path, "/deployments/"), "/"), "/")
	id := parts[0]
	if _, err := s.runtime.Deployment(r.Context(), id); err != nil {
		writeResult(w, r, nil, err)
		return
	}
	if len(parts) == 1 {
		switch r.Method {
		case http.MethodGet:
			value, err := s.runtime.Deployment(r.Context(), id)
			writeResult(w, r, value, err)
		case http.MethodPut:
			var input domain.Object
			if !decodeStrict(w, r, &input) {
				return
			}
			value, err := s.runtime.RenameDeployment(r.Context(), id, input)
			writeResult(w, r, value, err)
		case http.MethodDelete:
			err := s.runtime.DeleteObject(r.Context(), "applications", id)
			writeResult(w, r, domain.Object{"ok": true}, err)
		default:
			writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		}
		return
	}
	if parts[1] == "workspace" && len(parts) == 2 && r.Method == http.MethodGet {
		value, err := s.runtime.DeploymentWorkspace(r.Context(), id)
		writeResult(w, r, value, err)
		return
	}
	s.handleDeploymentActions(w, r, parts)
}
