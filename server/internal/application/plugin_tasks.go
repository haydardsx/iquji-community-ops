package application

import (
	"context"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) executePluginTask(ctx context.Context, task domain.Task) (summary string, executionErr error) {
	defer func() {
		if task.Action == "install_plugin" && executionErr != nil {
			r.markPluginInstallationFailed(ctx, task, executionErr)
		}
	}()
	if task.Action == "import_plugin_package" || task.Action == "remove_plugin_package" {
		return r.executePluginPackageTask(ctx, task)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "读取插件实例失败", err
	}
	instanceID := stringValue(task.Payload["instanceId"])
	instance := findObject(state.PluginInstances, instanceID)
	if instance == nil && task.Action == "uninstall_plugin" {
		return "插件实例已卸载", nil
	}
	pkg := objectMapFromAny(task.Payload["packageSnapshot"])
	manifest, err := pluginManifest(pkg)
	if err != nil {
		return "读取插件声明失败", err
	}
	if task.Action == "install_plugin" && instance == nil {
		for _, existing := range state.PluginInstances {
			if existing["serverId"] == task.TargetID && existing["pluginId"] == manifest.ID {
				return "插件实例已存在", errors.New("PLUGIN_INSTANCE_ALREADY_EXISTS")
			}
		}
		initialConfig := objectMapFromAny(task.Payload["config"])
		if initialConfig == nil {
			initialConfig = domain.Object{}
		}
		instance = domain.Object{"id": instanceID, "serverId": task.TargetID, "pluginId": manifest.ID, "packageId": pkg["id"], "version": manifest.Version, "status": "installing", "installationOperationId": task.ID, "config": cloneObject(initialConfig), "permissions": task.Payload["permissions"], "hostBindings": task.Payload["hostBindings"], "createdAt": domain.Now()}
		if manifest.ID == "iquops-health" {
			instance["health"] = domain.Object{"runtimeKind": monitoringPluginRuntime, "status": "installing"}
		}
		if err = r.Store.MutateState(ctx, func(s *domain.State) error {
			if findObject(s.PluginInstances, instanceID) == nil {
				s.PluginInstances = append(s.PluginInstances, instance)
			}
			return nil
		}); err != nil {
			return "保存插件安装意图失败", err
		}
	}
	if instance == nil || instance["serverId"] != task.TargetID {
		return "插件实例不存在", errors.New("PLUGIN_INSTANCE_NOT_FOUND")
	}
	if task.Action == "install_plugin" {
		if instance["installationOperationId"] == task.ID && stringValue(instance["installedAt"]) != "" && pluginInstallationMatches(instance, task) {
			return "插件安装已完成并核验", nil
		}
		if err = validatePluginInstallExecution(state, instance, task); err != nil {
			return "插件安装重试不再适用", err
		}
	}
	if expected := stringValue(task.Payload["expectedPackageId"]); expected != "" && instance["packageId"] != expected && instance["packageId"] != pkg["id"] {
		return "插件版本已变化", errors.New("PLUGIN_PACKAGE_MISMATCH")
	}
	if task.Action == "stop_plugin" || task.Action == "uninstall_plugin" {
		if err = pluginLifecycleRemovalGuard(state, instance, task.Action); err != nil {
			return "插件仍被使用", err
		}
	}
	if task.Action == "install_plugin" || task.Action == "upgrade_plugin" {
		if err = pluginDependencies(state, task.TargetID, manifest); err != nil {
			return "插件依赖不可用", err
		}
	}
	if task.Action == "upgrade_plugin" {
		old, oldErr := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
		if oldErr != nil {
			return "旧插件包不可用", oldErr
		}
		instance = cloneObject(instance)
		instance["previousImage"] = old.Image
	}
	input, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		return "读取插件服务器失败", err
	}
	config, permissions := objectMapFromAny(instance["config"]), objectStringSlice(instance["permissions"])
	if slices.Contains([]string{"install_plugin", "upgrade_plugin", "configure_plugin"}, task.Action) {
		config = objectMapFromAny(task.Payload["config"])
		permissions = objectStringSlice(task.Payload["permissions"])
	}
	if config == nil {
		config = domain.Object{}
	}
	if err = plugins.ValidateValue(manifest.ConfigSchema, config); err != nil {
		return "插件配置不匹配", err
	}
	for _, p := range permissions {
		if !slices.Contains(manifest.Permissions, p) {
			return "插件权限不匹配", errors.New("PLUGIN_PERMISSION_INVALID")
		}
		if task.Action == "upgrade_plugin" && !slices.Contains(objectStringSlice(instance["permissions"]), p) {
			return "升级不能增加权限", errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
		}
	}
	execution := PluginExecutionInput{OperationID: task.ID, Server: input.Server, SSHKey: input.SSHKey, Instance: instance, Manifest: manifest, Action: task.Action, Config: config, Permissions: permissions, PluginAction: stringValue(task.Payload["pluginAction"]), Arguments: objectMapFromAny(task.Payload["arguments"])}
	bindings := pluginBindings(instance["hostBindings"])
	if slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin"}, task.Action) {
		bindings = pluginBindings(task.Payload["hostBindings"])
	}
	if manifest.ID == "iquops-cert" && !slices.Contains([]string{"stop_plugin", "uninstall_plugin"}, task.Action) && !(task.Action == "invoke_plugin_action" && execution.PluginAction == "release") {
		if err = validateCertificateAuthorityConfig(config, bindings, permissions); err != nil {
			return "证书账户配置无效", err
		}
	}
	if task.Action == "upgrade_plugin" {
		if err = validatePluginUpgrade(state, instance, manifest, bindings); err != nil {
			return "插件升级兼容性检查失败", err
		}
		old := pluginBindings(instance["hostBindings"])
		for _, b := range bindings {
			if !slices.Contains(old, b) {
				return "升级不能增加资源授权", errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
			}
		}
	}
	if task.Action != "install_plugin" {
		previous := execution
		previous.Permissions = objectStringSlice(instance["permissions"])
		oldManifest, oldErr := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
		if oldErr != nil {
			return "旧插件声明无效", oldErr
		}
		previous.Manifest = oldManifest
		if pluginPreservesStopped(execution) {
			previous.Action = "stop_plugin"
		}
		execution.PreviousHostPolicy, err = r.pluginHostPolicy(ctx, state, previous, pluginBindings(instance["hostBindings"]))
		if err != nil {
			return "旧插件授权无效", err
		}
	}
	execution.HostPolicy, err = r.pluginHostPolicy(ctx, state, execution, bindings)
	if err != nil {
		return "插件宿主授权无效", err
	}
	if task.Action == "invoke_plugin_action" {
		if err = validatePluginAction(manifest, instance, PluginOperationInput{PluginAction: execution.PluginAction, Arguments: execution.Arguments}); err != nil {
			return "插件动作未授权", err
		}
		if err = validateCertificatePluginAction(state, instance, PluginOperationInput{PluginAction: execution.PluginAction, Arguments: execution.Arguments}); err != nil {
			return "证书资产不属于此签发实例", err
		}
	}
	var result domain.Object
	if task.Action == "install_plugin" {
		if err = r.Store.MutateState(ctx, func(s *domain.State) error {
			current := findObject(s.PluginInstances, instanceID)
			if err := validatePluginInstallExecution(*s, current, task); err != nil {
				return err
			}
			current["status"], current["installationOperationId"] = "installing", task.ID
			return nil
		}); err != nil {
			return "插件安装重试不再适用", err
		}
	}
	if err = r.preparePluginEnvironment(ctx, task, input, manifest); err != nil {
		return "插件共享环境不可用", err
	}
	if pkg["builtin"] == true {
		result, err = r.executeBuiltinPlugin(ctx, task, execution)
	} else if r.PluginExecutor != nil {
		result, err = r.PluginExecutor.Execute(ctx, execution)
	} else {
		err = errors.New("PLUGIN_EXECUTOR_NOT_CONFIGURED")
	}
	if err != nil {
		_ = r.Store.MutateState(context.WithoutCancel(ctx), func(s *domain.State) error {
			if current := findObject(s.PluginInstances, instanceID); current != nil {
				current["lastErrorCode"] = err.Error()
				if task.Action == "install_plugin" || err.Error() == "PLUGIN_ROLLBACK_FAILED" || err.Error() == "PLUGIN_HOST_ROLLBACK_FAILED" || err.Error() == "PLUGIN_STOP_FAILED" {
					current["status"] = "failed"
				}
			}
			return nil
		})
		return "插件操作失败", err
	}
	err = r.Store.MutateState(ctx, func(s *domain.State) error {
		current := findObject(s.PluginInstances, instanceID)
		if current == nil {
			return errors.New("PLUGIN_INSTANCE_NOT_FOUND")
		}
		if task.Action == "uninstall_plugin" {
			clearRemovedTinySLBSocket(s, current)
			s.PluginInstances = slices.DeleteFunc(s.PluginInstances, func(i domain.Object) bool { return i["id"] == instanceID })
			return nil
		}
		if task.Action == "invoke_plugin_action" {
			current["lastAction"] = execution.PluginAction
			current["lastActionAt"] = domain.Now()
			if (manifest.ID == "iquops-frps" || manifest.ID == "iquops-health") && execution.PluginAction == "status" {
				current["health"], current["checkedAt"] = result["health"], result["checkedAt"]
			}
		} else {
			current["config"], current["permissions"] = config, permissions
			current["hostBindings"] = bindings
			current["packageId"], current["version"] = pkg["id"], manifest.Version
			for _, key := range []string{"status", "health", "checkedAt"} {
				if value, ok := result[key]; ok {
					current[key] = value
				}
			}
		}
		if socket := stringValue(result["tinyslbSocket"]); socket != "" && manifest.ID == "iquops-tinyslb" {
			if server := findObject(s.Servers, stringValue(current["serverId"])); server != nil {
				server["tinyslbSocket"] = socket
			}
		}
		delete(current, "lastErrorCode")
		if task.Action == "install_plugin" {
			current["installedAt"] = domain.Now()
			delete(current, "failedInstallOperationId")
		}
		current["updatedAt"] = domain.Now()
		return nil
	})
	return "插件操作已完成并核验", err
}

func (r *Runtime) executePluginPackageTask(ctx context.Context, task domain.Task) (string, error) {
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if task.Action == "import_plugin_package" {
			pkg := objectMapFromAny(task.Payload["package"])
			if _, err := pluginManifest(pkg); err != nil {
				return err
			}
			if existing := pluginPackage(*state, task.TargetID); existing != nil {
				if existing["digest"] != pkg["digest"] {
					return errors.New("PLUGIN_PACKAGE_VERSION_CONFLICT")
				}
				return nil
			}
			state.PluginPackages = append(state.PluginPackages, pkg)
			return nil
		}
		for _, pending := range state.Tasks {
			if pending.ID != task.ID && domain.IsTaskActive(pending.Status) && objectMapFromAny(pending.Payload["packageSnapshot"])["id"] == task.TargetID {
				return errors.New("PLUGIN_PACKAGE_IN_USE")
			}
		}
		for _, instance := range state.PluginInstances {
			if instance["packageId"] == task.TargetID {
				return errors.New("PLUGIN_PACKAGE_IN_USE")
			}
		}
		state.PluginPackages = slices.DeleteFunc(state.PluginPackages, func(p domain.Object) bool { return p["id"] == task.TargetID })
		return nil
	})
	return "插件包目录已更新", err
}

func (r *Runtime) executeBuiltinPlugin(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	if in.Manifest.ID == "iquops-cert" && task.Action == "invoke_plugin_action" && in.PluginAction == "release" {
		return r.releasePluginCertificate(ctx, in, stringValue(in.Arguments["certificateId"]))
	}
	if in.Manifest.ID == "iquops-cert" && task.Action == "invoke_plugin_action" && in.PluginAction == "request" {
		result, err := r.VerifyCertificate(ctx, stringValue(in.Arguments["certificateId"]))
		return domain.Object(result), err
	}
	if in.Manifest.ID == "iquops-tinyslb" && stringValue(in.Config["driver"]) != "" && in.Config["driver"] != "traefik" {
		return nil, errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
	}
	if in.Manifest.ID == "iquops-deploy" {
		return r.executeDeploymentPlugin(ctx, task, in)
	}
	if in.Manifest.ID == "iquops-health" {
		return r.executeMonitoringPlugin(ctx, task, in)
	}
	if in.Manifest.ID == "iquops-frps" {
		return r.executeFrpsPlugin(ctx, task, in)
	}
	if r.BuiltinPluginExecutor == nil {
		return nil, errors.New("PLUGIN_BUILTIN_EXECUTOR_NOT_CONFIGURED")
	}
	result, err := r.BuiltinPluginExecutor.Execute(ctx, in)
	if err == nil && in.Manifest.ID == "iquops-tinyslb" && (task.Action == "install_plugin" || task.Action == "configure_plugin" && in.Config["driver"] == "traefik") {
		err = r.verifyInstalledPluginGateway(ctx, task)
	}
	return result, err
}
