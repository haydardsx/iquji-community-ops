package httpapi

import (
	"net/http"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Server) handleDomains(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet && r.URL.Query().Get("view") == "asset" {
		value, err := s.runtime.ListObjects(r.Context(), "domainAssets")
		writeResult(w, r, value, err)
		return
	}
	s.collection(w, r, "domains")
}

func (s *Server) handleCertificates(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		value, err := s.runtime.ListObjects(r.Context(), "certificates")
		writeResult(w, r, value, err)
	case http.MethodPost:
		var input domain.Object
		if !decode(w, r, &input) {
			return
		}
		value, err := s.runtime.CreateCertificate(r.Context(), input)
		writeResult(w, r, value, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}

func (s *Server) handleResolvers(w http.ResponseWriter, r *http.Request) {
	s.collection(w, r, "resolvers")
}

func (s *Server) handleIngresses(w http.ResponseWriter, r *http.Request) {
	s.collection(w, r, "ingresses")
}

func (s *Server) collection(w http.ResponseWriter, r *http.Request, collection string) {
	s.collectionNamed(w, r, collection, collection)
}

func (s *Server) collectionNamed(w http.ResponseWriter, r *http.Request, listName string, collection string) {
	switch r.Method {
	case http.MethodGet:
		value, err := s.runtime.ListObjects(r.Context(), listName)
		writeResult(w, r, value, err)
	case http.MethodPost:
		var input domain.Object
		if !decode(w, r, &input) {
			return
		}
		value, err := s.runtime.CreateObject(r.Context(), collection, application.SlugPrefix(collection), input)
		writeResult(w, r, value, err)
	default:
		writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
	}
}

func (s *Server) handleProjectsNested(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/projects/")
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeError(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND")
		return
	}
	if parts[0] == "application-templates" {
		s.handleApplicationTemplates(w, r, parts[1:])
		return
	}
	if parts[0] == "applications" {
		s.handleApplicationRoutes(w, r, parts[1:])
		return
	}
	if parts[0] == "release-plans" && len(parts) >= 2 {
		s.handleReleasePlanRoutes(w, r, parts[1:])
		return
	}
	projectID := parts[0]
	if len(parts) == 1 {
		switch r.Method {
		case http.MethodPut:
			var input domain.Object
			if !decode(w, r, &input) {
				return
			}
			value, err := s.runtime.UpdateObject(r.Context(), "projects", projectID, input)
			writeResult(w, r, value, err)
		case http.MethodDelete:
			err := s.runtime.DeleteObject(r.Context(), "projects", projectID)
			writeResult(w, r, map[string]any{"ok": true}, err)
		default:
			writeError(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND")
		}
		return
	}
	switch parts[1] {
	case "workspace":
		value, err := s.runtime.ProjectAssetWorkspace(r.Context(), projectID)
		writeResult(w, r, value, err)
	case "applications":
		if r.Method == http.MethodGet {
			value, err := s.runtime.ProjectApplications(r.Context(), projectID)
			writeResult(w, r, value, err)
			return
		}
		if r.Method == http.MethodPost {
			var input domain.Object
			if !decode(w, r, &input) {
				return
			}
			input["projectId"] = projectID
			value, err := s.runtime.SaveApplicationAsset(r.Context(), "", input)
			writeResult(w, r, value, err)
			return
		}
		fallthrough
	default:
		writeError(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND")
	}
}

func (s *Server) handleApplicationRoutes(w http.ResponseWriter, r *http.Request, parts []string) {
	if len(parts) == 0 {
		writeError(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND")
		return
	}
	id := parts[0]
	if len(parts) == 1 {
		switch r.Method {
		case http.MethodGet:
			value, err := s.runtime.ApplicationAsset(r.Context(), id)
			writeResult(w, r, value, err)
		case http.MethodPut:
			var input domain.Object
			if !decode(w, r, &input) {
				return
			}
			value, err := s.runtime.SaveApplicationAsset(r.Context(), id, input)
			writeResult(w, r, value, err)
		case http.MethodDelete:
			err := s.runtime.DeleteApplicationAsset(r.Context(), id)
			writeResult(w, r, map[string]any{"ok": true}, err)
		default:
			writeError(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED")
		}
		return
	}
	resolved, err := s.runtime.ResolveDeployment(r.Context(), id, r.URL.Query().Get("deploymentId"))
	if err != nil {
		writeResult(w, r, nil, err)
		return
	}
	parts[0] = resolved
	s.handleDeploymentActions(w, r, parts)
}

func (s *Server) handleDeploymentActions(w http.ResponseWriter, r *http.Request, parts []string) {
	id := parts[0]
	leaf := strings.Join(parts[1:], "/")
	if leaf == "rebuild" && r.Method == http.MethodPost {
		var request struct{}
		if r.ContentLength != 0 && !decodeStrict(w, r, &request) {
			return
		}
		task, err := s.runtime.CreateApplicationReleaseOperation(r.Context(), id, "")
		s.writeOperationRun(w, r, task.ID, err)
		return
	}
	switch {
	case leaf == "generations" && r.Method == http.MethodGet:
		value, err := s.runtime.ApplicationGenerations(r.Context(), id)
		writeResult(w, r, value, err)
	case (leaf == "generations/cleanup" || leaf == "generations/recover") && r.Method == http.MethodPost:
		var input struct {
			GenerationID string `json:"generationId"`
		}
		if !decodeStrict(w, r, &input) {
			return
		}
		var task domain.Task
		var err error
		if leaf == "generations/recover" {
			task, err = s.runtime.CreateGenerationRecovery(r.Context(), id, input.GenerationID)
		} else {
			task, err = s.runtime.CreateGenerationCleanup(r.Context(), id, input.GenerationID)
		}
		s.writeOperationRun(w, r, task.ID, err)
	case leaf == "deployment-eligibility" && r.Method == http.MethodGet:
		q := r.URL.Query()
		value, err := s.runtime.ApplicationDeploymentEligibility(r.Context(), id, strings.TrimSpace(q.Get("phase")), strings.TrimSpace(q.Get("runtimeKind")), strings.TrimSpace(q.Get("deploymentManagerServerId")))
		writeResult(w, r, value, err)
	case leaf == "runtime" && r.Method == http.MethodGet:
		value, err := s.runtime.ApplicationRuntime(r.Context(), id)
		writeResult(w, r, value, err)
	case leaf == "published-ports" && r.Method == http.MethodPatch:
		var input application.PublishedPortsPatch
		if !decodeStrict(w, r, &input) {
			return
		}
		value, err := s.runtime.UpdateApplicationPublishedPorts(r.Context(), id, input)
		writeResult(w, r, value, err)
	case leaf == "deployment-config" && r.Method == http.MethodPut:
		var input domain.Object
		if !decodeStrict(w, r, &input) {
			return
		}
		value, err := s.runtime.UpsertApplicationConfig(r.Context(), id, input)
		writeResult(w, r, value, err)
	case leaf == "release-plans/preview" && r.Method == http.MethodPost:
		var request releasePlanRequest
		if !decodeStrict(w, r, &request) {
			return
		}
		input, err := requestObject(request)
		if err != nil {
			writeResult(w, r, nil, err)
			return
		}
		value, err := s.runtime.ReleasePlanPreview(r.Context(), id, input)
		writeResult(w, r, value, err)
	case leaf == "release-plans" && r.Method == http.MethodPost:
		var request releasePlanRequest
		if !decodeStrict(w, r, &request) {
			return
		}
		input, err := requestObject(request)
		if err != nil {
			writeResult(w, r, nil, err)
			return
		}
		value, err := s.runtime.CreateReleasePlan(r.Context(), id, input)
		writeResult(w, r, value, err)
	case isApplicationAction(leaf) && r.Method == http.MethodPost:
		if leaf == "uninstall/preview" {
			value, err := s.runtime.ApplicationRuntime(r.Context(), id)
			writeResult(w, r, map[string]any{"uninstallPreview": value, "removeVolumes": false}, err)
			return
		}
		var request struct {
			RemoveVolumes   bool   `json:"removeVolumes"`
			ServiceSlotKey string `json:"serviceSlotKey"`
		}
		if r.ContentLength != 0 {
			if !decodeStrict(w, r, &request) {
				return
			}
		}
		task, err := s.runtime.CreateApplicationOperation(r.Context(), id, leaf, request.RemoveVolumes, request.ServiceSlotKey)
		s.writeOperationRun(w, r, task.ID, err)
	default:
		writeError(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND")
	}
}
