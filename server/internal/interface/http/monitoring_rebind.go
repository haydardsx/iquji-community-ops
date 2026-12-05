package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"net/http"
)

func (s *Server) handleMonitoringAgentRebindPreview(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		return
	}
	var input struct {
		ServerID      string `json:"serverId"`
		SourceAgentID string `json:"sourceAgentId"`
	}
	if !decodeStrict(w, r, &input) {
		return
	}
	value, err := s.runtime.PreviewMonitoringAgentRebind(r.Context(), input.ServerID, input.SourceAgentID)
	writeResult(w, r, value, err)
}

func (s *Server) handleMonitoringAgentRebind(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		return
	}
	var input struct {
		ServerID string `json:"serverId"`
		application.MonitoringAgentRebindInput
	}
	if !decodeStrict(w, r, &input) {
		return
	}
	task, err := s.runtime.RequestMonitoringAgentRebind(r.Context(), input.ServerID, input.MonitoringAgentRebindInput)
	s.writeOperationRun(w, r, task.ID, err)
}

func (s *Server) handleMonitoringAgentRebindCandidates(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		return
	}
	value, err := s.runtime.MonitoringAgentRebindCandidates(r.Context(), r.URL.Query().Get("serverId"))
	writeResult(w, r, value, err)
}
