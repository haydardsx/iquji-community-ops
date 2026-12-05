package application

import (
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func templatePluginSteps(state domain.State, template domain.Object, input TemplateInstallInput) ([]domain.Object, error) {
	requested, declarations, err := templatePluginDeclarations(template, input)
	if err != nil {
		return nil, err
	}
	steps := []domain.Object{}
	seen, visiting, usedBindings := map[string]string{}, map[string]bool{}, map[int]bool{}
	var add func(string, string, string, domain.Object) error
	add = func(id, version, server string, requested domain.Object) error {
		if server == "" {
			return errors.New("APPLICATION_TEMPLATE_ROLE_REQUIRED")
		}
		key := id + ":" + server
		if explicit := declarations[key]; explicit != nil {
			if explicit["version"] != version {
				return errors.New("PLUGIN_DEPENDENCY_VERSION_MISMATCH")
			}
			requested = explicit
		}
		if visiting[key] {
			return errors.New("PLUGIN_DEPENDENCY_CYCLE")
		}
		if old := seen[key]; old != "" {
			if old != version {
				return errors.New("PLUGIN_DEPENDENCY_VERSION_MISMATCH")
			}
			return nil
		}
		visiting[key] = true
		pkg := pluginPackage(state, id+"@"+version)
		if pkg == nil {
			return errors.New("PLUGIN_PACKAGE_NOT_FOUND")
		}
		manifest, err := pluginManifest(pkg)
		if err != nil {
			return err
		}
		for _, dep := range manifest.Dependencies {
			if err := add(dep.ID, dep.Version, server, domain.Object{}); err != nil {
				return err
			}
		}
		config := objectMapFromAny(requested["config"])
		permissions := objectStringSlice(requested["permissions"])
		bindings := []plugins.HostBinding{}
		bound := false
		for i, b := range input.PluginBindings {
			if b["pluginId"] == id && b["serverId"] == server {
				if bound || !objectOnlyContainsKeys(b, "pluginId", "serverId", "config", "permissions", "hostBindings") {
					return errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
				}
				config = objectMapFromAny(b["config"])
				permissions = objectStringSlice(b["permissions"])
				bindings = pluginBindings(b["hostBindings"])
				usedBindings[i] = true
				bound = true
			}
		}
		if id == "iquops-cert" {
			input := PluginOperationInput{Config: config, HostBindings: bindings}
			snapshot := domain.Task{Payload: domain.Object{}}
			if err := resolveCertificateAccount(state, &input, &snapshot); err != nil {
				return err
			}
			config, bindings = input.Config, input.HostBindings
		}
		if id == "iquops-deploy" && requested["requiresBuild"] == true && deploymentPluginRole(config) != "build" {
			return errors.New("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED")
		}
		var existing domain.Object
		for _, instance := range state.PluginInstances {
			if instance["serverId"] == server && instance["pluginId"] == id {
				existing = instance
				break
			}
		}
		status := "install"
		if existing != nil {
			if existing["packageId"] != pkg["id"] {
				return errors.New("APPLICATION_TEMPLATE_INSTANCE_NOT_READY")
			}
			if existing["status"] != "running" {
				// 显式恢复只能接续该次失败安装创建的实例。
				previous := findTask(state.Tasks, input.ResumeOperationID)
				owned := false
				if previous != nil && previous.Action == templateInstallAction && previous.TargetID == input.ApplicationID && previous.Status == "failed" {
					for _, old := range objectSlice(objectMapFromAny(previous.Payload["plan"])["plugins"]) {
						if old["instanceId"] == existing["id"] && old["status"] != "reuse" {
							owned = true
						}
					}
				}
				if !owned {
					return errors.New("APPLICATION_TEMPLATE_INSTANCE_NOT_READY")
				}
			} else {
				status = "reuse"
			}
			if len(config) > 0 && routeRevision(config) != routeRevision(existing["config"]) {
				return errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
			}
			if !bound {
				for _, required := range permissions {
					if !slices.Contains(objectStringSlice(existing["permissions"]), required) {
						return errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
					}
				}
				config = objectMapFromAny(existing["config"])
				permissions = objectStringSlice(existing["permissions"])
				bindings = pluginBindings(existing["hostBindings"])
			}
			if routeRevision(config) != routeRevision(existing["config"]) || routeRevision(permissions) != routeRevision(objectStringSlice(existing["permissions"])) || routeRevision(bindings) != routeRevision(pluginBindings(existing["hostBindings"])) {
				return errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
			}
		}
		if config == nil {
			config = domain.Object{}
		}
		if err := plugins.ValidateValue(manifest.ConfigSchema, config); err != nil {
			return err
		}
		for _, p := range permissions {
			if !slices.Contains(manifest.Permissions, p) {
				return errors.New("PLUGIN_PERMISSION_INVALID")
			}
		}
		if err := validatePluginHostBindings(state, manifest, bindings, permissions); err != nil {
			return err
		}
		if id == "iquops-cert" {
			if err := validateCertificateAuthorityConfig(config, bindings, permissions); err != nil {
				return err
			}
		}
		if manifest.ID != "iquops-deploy" && manifest.ID != "iquops-health" && serverRuntimeMetrics(findObject(state.Servers, server))["swarmControlAvailable"] != true {
			return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
		}
		step := domain.Object{"serverId": server, "pluginId": id, "packageSnapshot": pkg, "config": config, "permissions": permissions, "hostBindings": templateHostBindings(bindings), "status": status}
		if existing != nil {
			step["instanceId"] = existing["id"]
		}
		steps = append(steps, step)
		seen[key] = version
		delete(visiting, key)
		return nil
	}
	for _, item := range requested {
		if err := add(stringValue(item["pluginId"]), stringValue(item["version"]), stringValue(item["serverId"]), item); err != nil {
			return nil, err
		}
	}
	if len(usedBindings) != len(input.PluginBindings) {
		return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
	}
	return steps, nil
}

func templateInstallsBuild(steps []domain.Object, serverID string) bool {
	for _, s := range steps {
		if s["serverId"] == serverID && s["pluginId"] == "iquops-deploy" && s["status"] == "install" && objectMapFromAny(s["config"])["role"] == "build" {
			return true
		}
	}
	return false
}

func templateHostBindings(bindings []plugins.HostBinding) []domain.Object {
	result := []domain.Object{}
	for _, b := range bindings {
		result = append(result, domain.Object{"name": b.Name, "secretRef": b.SecretRef})
	}
	return result
}
