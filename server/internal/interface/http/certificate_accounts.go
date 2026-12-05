package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"net/http"
)

func (s *Server) registerCertificateAccountRoutes() {
	s.mux.HandleFunc("GET /platform/certificate-accounts", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.CertificateAccounts(r.Context())
		writeResult(w, r, value, err)
	})
	save := func(w http.ResponseWriter, r *http.Request) {
		var input application.CertificateAccountInput
		if !decodeStrict(w, r, &input) {
			return
		}
		task, err := s.runtime.RequestCertificateAccount(r.Context(), "save_certificate_account", r.PathValue("accountId"), input)
		s.writeCertificateAccountOperation(w, r, task, err)
	}
	s.mux.HandleFunc("POST /platform/certificate-accounts", save)
	s.mux.HandleFunc("PUT /platform/certificate-accounts/{accountId}", save)
	s.mux.HandleFunc("DELETE /platform/certificate-accounts/{accountId}", func(w http.ResponseWriter, r *http.Request) {
		task, err := s.runtime.RequestCertificateAccount(r.Context(), "delete_certificate_account", r.PathValue("accountId"), application.CertificateAccountInput{})
		s.writeCertificateAccountOperation(w, r, task, err)
	})
}

func (s *Server) writeCertificateAccountOperation(w http.ResponseWriter, r *http.Request, task domain.Task, err error) {
	if err != nil {
		writeResult(w, r, nil, err)
		return
	}
	run, err := s.runtime.GetOperationRun(r.Context(), task.ID)
	writeResult(w, r, run, err)
}
