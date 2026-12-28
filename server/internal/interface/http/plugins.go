package httpapi

import (
	"net/http"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func (s *Server) RegisterPluginRoutes() {
	s.registerCertificateAccountRoutes()
	s.mux.HandleFunc("GET /platform/plugins", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.PluginPackages(r.Context())
		writeResult(w, r, value, err)
	})
	s.mux.HandleFunc("GET /platform/home/cards", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.PluginHomeCards(r.Context())
		writeResult(w, r, value, err)
	})
	s.mux.HandleFunc("POST /platform/plugins/import", func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, plugins.MaxPackageBytes)
		task, err := s.runtime.ImportPluginPackage(r.Context(), r.Body)
		writeTask(w, r, task, err)
	})
	for _, choice := range []string{"enable", "disable"} {
		s.mux.HandleFunc("POST /platform/plugins/{packageId}/"+choice, func(w http.ResponseWriter, r *http.Request) {
			task, err := s.runtime.ChangePluginPackage(r.Context(), r.PathValue("packageId"), choice)
			writeTask(w, r, task, err)
		})
	}
	s.mux.HandleFunc("DELETE /platform/plugins/{packageId}", func(w http.ResponseWriter, r *http.Request) {
		task, err := s.runtime.RemovePluginPackage(r.Context(), r.PathValue("packageId"))
		writeTask(w, r, task, err)
	})
	s.mux.HandleFunc("GET /platform/plugin-instances", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.PluginInstances(r.Context(), "")
		writeResult(w, r, value, err)
	})
	s.mux.HandleFunc("GET /platform/plugin-instances/{instanceId}/frontend", func(w http.ResponseWriter, r *http.Request) {
		value, err := s.runtime.PluginFrontend(r.Context(), r.PathValue("instanceId"))
		writeResult(w, r, value, err)
	})
}

func (s *Server) handleServerPlugins(w http.ResponseWriter, r *http.Request, id, rest string) {
	if rest == "plugins" && r.Method == http.MethodGet {
		value, err := s.runtime.PluginInstances(r.Context(), id)
		writeResult(w, r, value, err)
		return
	}
	if rest == "plugins/operations" && r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var input application.PluginOperationInput
		if decodeStrict(w, r, &input) {
			task, err := s.runtime.RequestPluginOperation(r.Context(), id, input)
			writeTask(w, r, task, err)
		}
		return
	}
	writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
}
