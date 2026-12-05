package httpapi

import "net/http"

func (s *Server) handleReleaseCheck(w http.ResponseWriter, r *http.Request) {
	value, err := s.runtime.CheckRelease(r.Context())
	writeResult(w, r, value, err)
}
