package httpapi

import "net/http"

func (s *Server) desktopPreferences(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		value, err := s.runtime.Store.DesktopPreferences(r.Context())
		writeResult(w, r, value, err)
		return
	}
	var input struct {
		Key   string `json:"key"`
		Value string `json:"value"`
	}
	if !decodeStrict(w, r, &input) {
		return
	}
	allowed := false
	switch input.Key {
	case "iquops.theme":
		allowed = input.Value == "system" || input.Value == "light" || input.Value == "dark"
	case "iquops.language":
		allowed = input.Value == "zh-CN" || input.Value == "en-US"
	case "iquops.sidebarCollapsed":
		allowed = input.Value == "true" || input.Value == "false"
	}
	if !allowed {
		writeError(w, r, http.StatusBadRequest, "INVALID_DESKTOP_PREFERENCE")
		return
	}
	err := s.runtime.Store.SetDesktopPreference(r.Context(), input.Key, input.Value)
	writeResult(w, r, map[string]bool{"saved": err == nil}, err)
}
