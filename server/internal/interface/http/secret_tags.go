package httpapi

import (
	"net/http"
	"strings"
)

func (s *Server) handleSecretTags(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet && r.URL.Path == "/secrets/tags" {
		result, err := s.runtime.SecretTags(r.Context())
		writeResult(w, r, result, err)
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/secrets/tags/")
	if r.URL.Path == "/secrets/tags" {
		id = ""
	} else if id == "" || strings.Contains(id, "/") {
		writeError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND")
		return
	}
	if (id == "" && r.Method != http.MethodPost) ||
		(id != "" && r.Method != http.MethodPut && r.Method != http.MethodDelete) {
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		return
	}
	var input struct {
		Name string `json:"name"`
	}
	action := "save_secret_tag"
	if r.Method == http.MethodDelete {
		action = "delete_secret_tag"
	} else if r.Method == http.MethodPost || r.Method == http.MethodPut {
		if !decodeStrict(w, r, &input) {
			return
		}
	} else {
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		return
	}
	task, err := s.runtime.RequestSecretTag(r.Context(), action, id, input.Name)
	if err != nil {
		writeResult(w, r, nil, err)
		return
	}
	result, err := s.runtime.GetOperationRun(r.Context(), task.ID)
	writeResult(w, r, result, err)
}
