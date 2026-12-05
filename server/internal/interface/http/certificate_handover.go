package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"net/http"
)

func (s *Server) handleCertificateHandover(w http.ResponseWriter, r *http.Request, serverID string) {
	switch r.Method {
	case http.MethodGet:
		value, err := s.runtime.CertificateHandoverPreview(r.Context(), serverID, r.URL.Query().Get("pluginInstanceId"))
		writeResult(w, r, value, err)
	case http.MethodPost:
		var input application.CertificateHandoverInput
		if !decodeStrict(w, r, &input) {
			return
		}
		task, err := s.runtime.RequestCertificateHandover(r.Context(), serverID, input)
		s.writeCertificateAccountOperation(w, r, task, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}
