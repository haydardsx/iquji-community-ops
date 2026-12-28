package application

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type PluginOperationInput struct {
	HostBindings []plugins.HostBinding `json:"hostBindings,omitempty"`
	Action       string                `json:"action"`
	InstanceID   string                `json:"instanceId,omitempty"`
	PackageID    string                `json:"packageId,omitempty"`
	Config       domain.Object         `json:"config,omitempty"`
	Permissions  []string              `json:"permissions,omitempty"`
	PluginAction string                `json:"pluginAction,omitempty"`
	Arguments    domain.Object         `json:"arguments,omitempty"`
}

func pluginObject(value any) domain.Object {
	data, _ := json.Marshal(value)
	var out domain.Object
	_ = json.Unmarshal(data, &out)
	return out
}
func pluginManifest(item domain.Object) (plugins.Manifest, error) {
	data, _ := json.Marshal(item["manifest"])
	return plugins.DecodeManifest(data, item["builtin"] == true)
}
func builtinPackages() []domain.Object {
	items := []domain.Object{}
	for _, m := range plugins.Builtins() {
		items = append(items, domain.Object{"id": m.ID + "@" + m.Version, "manifest": pluginObject(m), "builtin": true, "digest": "builtin"})
	}
	return items
}
func pluginPackage(state domain.State, id string) domain.Object {
	return findObject(allPluginPackages(state), id)
}

func (r *Runtime) PluginPackages(ctx context.Context) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	items := catalogPackages(state)
	impacts := packageImpacts(state, items, "")
	for index, item := range items {
		items[index] = cloneObject(item)
		items[index]["removalImpact"] = impacts[stringValue(item["id"])].public()
		delete(items[index], "frontendHtml")
		if choice := state.PluginChoices[packageChoiceKey(item)]; choice != "" {
			items[index]["choice"] = choice
		}
	}
	return domain.Object{"items": items, "total": len(items)}, nil
}

// PluginHomeCards 返回首页可展示的插件声明和实例摘要。该接口只读取状态，不创建任务。
func (r *Runtime) PluginHomeCards(ctx context.Context) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	requests := []homeRequest{}
	for _, pkg := range allPluginPackages(state) {
		manifest, decodeErr := pluginManifest(pkg)
		if decodeErr != nil {
			continue
		}
		instances := []domain.Object{}
		for _, instance := range state.PluginInstances {
			if stringValue(instance["pluginId"]) == manifest.ID && (instance["packageId"] == pkg["id"] || pkg["builtin"] == true && stringValue(instance["packageId"]) == "") {
				instances = append(instances, instance)
			}
		}
		if !hasRunningPluginHomeInstance(instances) {
			continue
		}
		for _, declaration := range manifest.HomeCards {
			approved := []domain.Object{}
			for _, action := range manifest.Actions {
				if action.ID != declaration.Action || !action.ReadOnly {
					continue
				}
				for _, instance := range instances {
					if manifest.AllowsAction(action, objectStringSlice(instance["permissions"])) && instance["status"] != "stopped" && !pluginRequiresApproval(instance) {
						approved = append(approved, instance)
					}
				}
			}
			if !hasRunningPluginHomeInstance(approved) {
				continue
			}
			requests = append(requests, homeRequest{pkg: pkg, manifest: manifest, declaration: declaration, instances: approved})
		}
	}
	return r.collectHomeCards(ctx, state, requests)
}

func publicPluginInstance(instance domain.Object) domain.Object {
	item := cloneObject(instance)
	delete(item, "lastAppliedPluginTask")
	delete(item, "retainedBindings")
	return item
}

func (r *Runtime) PluginInstances(ctx context.Context, serverID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	items := []domain.Object{}
	for _, item := range state.PluginInstances {
		if serverID == "" || item["serverId"] == serverID {
			public := publicPluginInstance(item)
			if public["config"] == nil {
				public["config"] = domain.Object{}
			}
			public["canRetryInstall"] = failedPluginInstallation(state, item) != nil
			public["sharedDependencies"] = pluginEnvironmentBindings(state, item)
			if legacyInstanceCapability(item) == "host-monitoring" && !monitoringPluginBound(state, item) && objectMapFromAny(item["health"])["runtimeKind"] != monitoringPluginRuntime {
				health := cloneObject(objectMapFromAny(item["health"]))
				if health == nil {
					health = domain.Object{}
				}
				health["runtimeKind"], health["status"] = "legacy-health", "pending_configuration"
				public["health"] = health
			}
			items = append(items, public)
		}
	}
	return domain.Object{"items": items, "total": len(items)}, nil
}

func (r *Runtime) ImportPluginPackage(ctx context.Context, input io.Reader) (domain.Task, error) {
	pkg, err := plugins.ReadPackage(input)
	if err != nil {
		return domain.Task{}, err
	}
	if err = plugins.StorePackage(filepath.Join(r.Config.StateDir, "plugins", "packages"), pkg); err != nil {
		return domain.Task{}, err
	}
	id := pkg.Manifest.ID + "@" + pkg.Manifest.Version
	task := newTask("import_plugin_package", "plugin_package", id, pkg.Manifest.Name, domain.Object{"package": domain.Object{"id": id, "manifest": pluginObject(pkg.Manifest), "digest": pkg.Digest, "builtin": false, "frontendHtml": string(pkg.Files["ui/index.html"])}})
	err = r.Store.MutateState(ctx, func(state *domain.State) error {
		if old := findObject(catalogPackages(*state), id); old != nil && old["digest"] != pkg.Digest {
			return errors.New("PLUGIN_PACKAGE_VERSION_CONFLICT")
		}
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) RemovePluginPackage(ctx context.Context, id string) (domain.Task, error) {
	return r.ChangePluginPackage(ctx, id, "remove")
}

func (r *Runtime) RequestPluginOperation(ctx context.Context, serverID string, input PluginOperationInput) (domain.Task, error) {
	if !slices.Contains([]string{"install_plugin", "configure_plugin", "start_plugin", "stop_plugin", "upgrade_plugin", "uninstall_plugin", "invoke_plugin_action"}, input.Action) {
		return domain.Task{}, errors.New("PLUGIN_OPERATION_UNSUPPORTED")
	}
	requested := input
	if input.Config == nil {
		input.Config = domain.Object{}
	}
	if input.Arguments == nil {
		input.Arguments = domain.Object{}
	}
	if input.Permissions == nil {
		input.Permissions = []string{}
	}
	task := newTask(input.Action, "server", serverID, "插件", pluginObject(input))
	// 空配置也是有效对象，不能被 omitempty 丢成 null。
	task.Payload["config"] = input.Config
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if findObject(state.Servers, serverID) == nil {
			return errors.New("SERVER_NOT_FOUND")
		}
		if reused, e := reuseTaskRequest(ctx, *state, &task); e != nil {
			return e
		} else if reused {
			return checkPluginTargets(ctx, objectStringSlice(task.Payload["assetTargets"]), "")
		}
		instance := findObject(state.PluginInstances, input.InstanceID)
		if input.Action == "install_plugin" && input.InstanceID == "" {
			input.InstanceID = domain.NewID("plugin")
			task.Payload["instanceId"] = input.InstanceID
		} else {
			if instance == nil || instance["serverId"] != serverID {
				return errors.New("PLUGIN_INSTANCE_NOT_FOUND")
			}
			if input.PackageID == "" {
				input.PackageID = stringValue(instance["packageId"])
				task.Payload["packageId"] = input.PackageID
			}
		}
		pkg := pluginPackage(*state, input.PackageID)
		if pkg == nil {
			return errors.New("PLUGIN_PACKAGE_NOT_FOUND")
		}
		m, e := pluginManifest(pkg)
		if e != nil {
			return e
		}
		if pluginRequiresApproval(instance) && !slices.Contains([]string{"configure_plugin", "stop_plugin", "uninstall_plugin"}, input.Action) {
			return errors.New("PLUGIN_PERMISSION_REQUIRED")
		}
		if instance != nil && instance["pluginId"] != m.ID {
			return errors.New("PLUGIN_ID_MISMATCH")
		}
		if instance != nil && input.Action != "upgrade_plugin" && instance["packageId"] != input.PackageID {
			return errors.New("PLUGIN_PACKAGE_MISMATCH")
		}
		if input.Action == "install_plugin" {
			for _, existing := range state.PluginInstances {
				if existing["serverId"] == serverID && existing["pluginId"] == m.ID && existing["id"] != input.InstanceID {
					return errors.New("PLUGIN_INSTANCE_ALREADY_EXISTS")
				}
			}
			if instance != nil {
				if e = preparePluginInstallRetry(*state, instance, requested, &input, &task); e != nil {
					return e
				}
			}
		}
		capability := adapterCapability(m, pkg["builtin"] == true)
		if capability == "gateway" && stringValue(input.Config["driver"]) != "" && input.Config["driver"] != "traefik" {
			return errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
		}
		if capability == "certificate-http01" && slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin"}, input.Action) {
			if input.Action == "upgrade_plugin" && input.Config["certificateAccountId"] != objectMapFromAny(instance["config"])["certificateAccountId"] {
				return errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
			}
			if e = resolveCertificateAccount(*state, &input, &task); e != nil {
				return e
			}
		}
		if input.Action == "configure_plugin" || input.Action == "install_plugin" || input.Action == "upgrade_plugin" {
			if e = plugins.ValidateValue(m.ConfigSchema, input.Config); e != nil {
				return e
			}
		}
		for _, permission := range input.Permissions {
			if !slices.Contains(m.Permissions, permission) {
				return errors.New("PLUGIN_PERMISSION_INVALID")
			}
		}
		if e = validatePluginHostBindings(*state, m, input.HostBindings, input.Permissions); e != nil {
			return e
		}
		if capability == "certificate-http01" && slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin"}, input.Action) {
			if e = validateCertificateAuthorityConfig(input.Config, input.HostBindings, input.Permissions); e != nil {
				return e
			}
		}
		if input.Action == "upgrade_plugin" {
			if e = validatePluginUpgrade(*state, instance, m, input.HostBindings); e != nil {
				return e
			}
			for _, b := range input.HostBindings {
				if !slices.Contains(pluginBindings(instance["hostBindings"]), b) {
					return errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
				}
			}
			for _, p := range input.Permissions {
				if !slices.Contains(objectStringSlice(instance["permissions"]), p) {
					return errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
				}
			}
		}
		if input.Action == "invoke_plugin_action" {
			if e = validatePluginAction(m, instance, input); e != nil {
				return e
			}
			if e = validateCertificatePluginAction(*state, instance, input); e != nil {
				return e
			}
		}
		if input.Action == "stop_plugin" || input.Action == "uninstall_plugin" {
			if e = pluginLifecycleRemovalGuard(*state, instance, input.Action); e != nil {
				return e
			}
		}
		if input.Action == "install_plugin" || input.Action == "configure_plugin" || input.Action == "upgrade_plugin" || input.Action == "start_plugin" {
			if e = pluginDependencies(*state, serverID, m); e != nil {
				return e
			}
		}
		if instance != nil {
			task.Payload["expectedPackageId"] = instance["packageId"]
			if input.Action != "install_plugin" {
				task.Payload["expectedGrantRevision"] = pluginGrantRevision(instance)
			}
		}
		if err := checkPluginOperationTargets(ctx, &task, instance, input); err != nil {
			return err
		}
		task.TargetName = m.Name
		task.Payload["packageSnapshot"] = pkg
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func validatePluginAction(m plugins.Manifest, instance domain.Object, input PluginOperationInput) error {
	if instance["status"] != "running" {
		return errors.New("PLUGIN_INSTANCE_NOT_RUNNING")
	}
	for _, action := range m.Actions {
		if action.ID == input.PluginAction {
			if !m.AllowsAction(action, objectStringSlice(instance["permissions"])) {
				return errors.New("PLUGIN_PERMISSION_DENIED")
			}
			if err := plugins.ValidateValue(action.InputSchema, input.Arguments); err != nil {
				return err
			}
			if action.ID == m.TemplateAction {
				// 工作区和 MCP 直接调用也须遵循模板声明，参数不能替代真实的应用绑定。
				return validateProviderGrant(m, action.ID, objectStringSlice(instance["permissions"]), pluginBindings(instance["hostBindings"]), stringValue(input.Arguments["applicationId"]))
			}
			return nil
		}
	}
	return errors.New("PLUGIN_ACTION_UNDECLARED")
}

func pluginDependencies(state domain.State, serverID string, m plugins.Manifest) error {
	if err := pluginEnvironmentVersionGuard(serverRuntimeMetrics(findObject(state.Servers, serverID)), m); err != nil {
		return err
	}
	for _, dep := range m.Dependencies {
		found := false
		for _, i := range state.PluginInstances {
			if i["serverId"] == serverID && i["pluginId"] == dep.ID && i["version"] == dep.Version && i["status"] == "running" && pluginPackage(state, dep.ID+"@"+dep.Version) != nil {
				found = true
			}
		}
		if !found {
			return errors.New("PLUGIN_DEPENDENCY_UNAVAILABLE")
		}
	}
	return nil
}

func pluginRemovalGuard(state domain.State, instance domain.Object) error {
	if err := deploymentPluginRemovalGuard(state, instance); err != nil {
		return err
	}
	if err := certificatePluginRemovalGuard(state, instance); err != nil {
		return err
	}
	for _, i := range state.PluginInstances {
		if i["serverId"] != instance["serverId"] || i["id"] == instance["id"] {
			continue
		}
		m, err := pluginManifest(findObject(catalogPackages(state), stringValue(i["packageId"])))
		if err != nil {
			return err
		}
		for _, d := range m.Dependencies {
			if d.ID == instance["pluginId"] {
				return errors.New("PLUGIN_INSTANCE_IN_USE")
			}
		}
	}
	serverID := stringValue(instance["serverId"])
	capability := legacyInstanceCapability(instance)
	if capability == "gateway" && tinySLBBusinessReference(state, serverID) {
		return errors.New("PLUGIN_INSTANCE_IN_USE")
	}
	if capability == "tunnel-server" {
		_, err := frpsUninstallImpact(state, serverID)
		return err
	}
	if capability == "gateway" || capability == "certificate-http01" {
		for _, ingress := range state.Ingresses {
			if containsString(objectStringSlice(ingress["serverIds"]), serverID) {
				return errors.New("PLUGIN_INSTANCE_IN_USE")
			}
		}
	}
	return nil
}

func (r *Runtime) PluginFrontend(ctx context.Context, instanceID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	instance := findObject(state.PluginInstances, instanceID)
	if instance == nil {
		return nil, errors.New("PLUGIN_INSTANCE_NOT_FOUND")
	}
	pkg := pluginPackage(state, stringValue(instance["packageId"]))
	m, err := pluginManifest(pkg)
	if err != nil {
		return nil, err
	}
	if instance["status"] != "running" || pluginRequiresApproval(instance) || m.ID != instance["pluginId"] {
		return nil, errors.New("PLUGIN_INSTANCE_NOT_RUNNING")
	}
	if m.Frontend == "" {
		if len(m.Actions) == 0 {
			return nil, errors.New("PLUGIN_FRONTEND_UNAVAILABLE")
		}
		return domain.Object{"html": "", "manifest": pluginObject(m), "instance": publicPluginInstance(instance)}, nil
	}
	if html, ok := pkg["frontendHtml"].(string); ok {
		return domain.Object{"html": html, "manifest": pluginObject(m), "instance": publicPluginInstance(instance)}, nil
	}
	content, err := os.ReadFile(filepath.Join(r.Config.StateDir, "plugins", "packages", stringValue(pkg["digest"]), "ui", "index.html"))
	if err != nil {
		return nil, err
	}
	return domain.Object{"html": string(content), "manifest": pluginObject(m), "instance": publicPluginInstance(instance)}, nil
}
