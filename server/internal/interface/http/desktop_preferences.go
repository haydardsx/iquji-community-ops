package httpapi

import (
	"encoding/json"
	"net/http"
)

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
	case "iquops.themePreset":
		switch input.Value {
		case "linear", "hand-drawn", "neumorphism", "cyberpunk", "glassmorphism":
			allowed = true
		}
	case "iquops.language":
		allowed = input.Value == "zh-CN" || input.Value == "en-US"
	case "iquops.sidebarCollapsed":
		allowed = input.Value == "true" || input.Value == "false"
	case "iquops.homeLayout":
		// 布局只作为本机偏好保存，服务端验证 JSON 形状并限制大小，避免偏好表被任意内容占用。
		var layout struct {
			Version int `json:"version"`
			Cards   []struct {
				ID      string `json:"id"`
				Visible bool   `json:"visible"`
				Size    string `json:"size"`
			} `json:"cards"`
		}
		allowed = len(input.Value) <= 64*1024 && json.Unmarshal([]byte(input.Value), &layout) == nil && layout.Version == 1
		if allowed {
			for _, card := range layout.Cards {
				if card.ID == "" || (card.Size != "small" && card.Size != "medium" && card.Size != "large") {
					allowed = false
					break
				}
			}
		}
	}
	if !allowed {
		writeError(w, r, http.StatusBadRequest, "INVALID_DESKTOP_PREFERENCE")
		return
	}
	err := s.runtime.Store.SetDesktopPreference(r.Context(), input.Key, input.Value)
	writeResult(w, r, map[string]bool{"saved": err == nil}, err)
}
