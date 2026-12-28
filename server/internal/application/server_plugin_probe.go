package application

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 重新探测只读取插件的握手和健康状态，不调用启动、配置或安装动作。
func (r *Runtime) probeServerPlugins(ctx context.Context, input ServerRuntimeExecutionInput, result domain.Object) error {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	observations := domain.Object{}
	var client *ssh.Client
	defer func() {
		if client != nil {
			_ = client.Close()
		}
	}()
	for _, instance := range state.PluginInstances {
		if instance["serverId"] != input.Server["id"] {
			continue
		}
		pluginID := stringValue(instance["pluginId"])
		pkg := pluginPackage(state, stringValue(instance["packageId"]))
		manifest, manifestErr := pluginManifest(pkg)
		if instance["status"] != "running" || pluginRequiresApproval(instance) || manifestErr != nil || manifest.ID != pluginID {
			continue
		}
		if pkg["builtin"] == true && (slices.Contains(manifest.Capabilities, "application-deployment") || slices.Contains(manifest.Capabilities, "tunnel-server")) {
			continue
		}
		observation := domain.Object{"checkedAt": result["checkedAt"], "status": "unavailable"}
		observations[stringValue(instance["id"])] = observation
		if pkg["builtin"] == true && slices.Contains(manifest.Capabilities, "host-monitoring") {
			observation["runtimeKind"] = monitoringPluginRuntime
			if !monitoringPluginBound(state, instance) {
				observation["status"], observation["runtimeKind"] = "pending_configuration", "legacy-health"
			} else if objectMapFromAny(result["metrics"])["agent"] == true {
				observation["status"] = "healthy"
			}
			continue
		}
		if objectMapFromAny(result["metrics"])["ssh"] != true {
			observation["errorCode"] = "SSH_UNAVAILABLE"
			continue
		}
		probeCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		err = nil
		if client == nil {
			client, err = sshClient(probeCtx, input.Server, input.SSHKey)
		}
		if err != nil {
			observation["errorCode"] = "SSH_UNAVAILABLE"
			cancel()
			continue
		}
		in := PluginExecutionInput{OperationID: domain.NewID("probe"), Server: input.Server, Instance: instance, Manifest: manifest}
		if err = assertPluginOwnership(probeCtx, client, in); err == nil {
			var handshake domain.Object
			handshake, err = pluginRPC(probeCtx, client, in, "plugin.handshake", domain.Object{"protocolVersion": manifest.ProtocolVersion})
			if err == nil && (handshake["id"] != manifest.ID || handshake["version"] != manifest.Version || int(numberValue(handshake["protocolVersion"])) != manifest.ProtocolVersion) {
				observation["errorCode"] = "PLUGIN_HANDSHAKE_MISMATCH"
			} else if err == nil {
				var health domain.Object
				health, err = pluginRPC(probeCtx, client, in, "plugin.health", domain.Object{})
				if err == nil {
					observation["status"] = firstNonEmptyString(stringValue(health["status"]), "unknown")
				}
			}
		}
		if err != nil {
			observation["errorCode"] = stableErrorCode(err, "PLUGIN_HEALTH_FAILED")
		}
		cancel()
	}
	result["pluginProbes"] = observations
	result["componentChecks"] = result["checks"]
	result["checks"] = serverPluginChecks(state, stringValue(input.Server["id"]), result)
	return nil
}

// 底层组件事实仅供所属插件汇总；未安装的插件不生成一排“组件缺失”。
func serverPluginChecks(state domain.State, serverID string, health domain.Object) []domain.Object {
	raw := objectSlice(health["componentChecks"])
	if raw == nil {
		raw = objectSlice(health["checks"])
	}
	checks := []domain.Object{}
	components := map[string]domain.Object{}
	for _, check := range raw {
		name := strings.ToLower(firstNonEmptyString(stringValue(check["name"]), stringValue(check["code"])))
		components[name] = check
		if name == "ssh" || name == "platform" {
			checks = append(checks, cloneObject(check))
		}
	}
	observations := objectMapFromAny(health["pluginProbes"])
	for _, instance := range state.PluginInstances {
		if instance["serverId"] != serverID {
			continue
		}
		pluginID, instanceID := stringValue(instance["pluginId"]), stringValue(instance["id"])
		capability := legacyInstanceCapability(instance)
		if pluginRequiresApproval(instance) || state.PluginChoices[pluginID] != "" || state.PluginChoices[stringValue(instance["packageId"])] != "" {
			continue
		}
		label := pluginID
		if manifest, err := pluginManifest(pluginPackage(state, stringValue(instance["packageId"]))); err == nil {
			label = manifest.Name
		}
		details := domain.Object{"pluginId": pluginID, "instanceId": instanceID, "pluginName": label, "kind": "instance", "state": instance["status"]}
		status, summary := serverRuntimeCheckWarning, "PLUGIN_HEALTH_UNVERIFIED"
		switch instance["status"] {
		case "stopped":
			status, summary = serverRuntimeCheckSkipped, "PLUGIN_STOPPED"
		case "failed":
			status, summary = serverRuntimeCheckDanger, firstNonEmptyString(stringValue(instance["lastErrorCode"]), "PLUGIN_HEALTH_FAILED")
		case "running":
			if capability == "application-deployment" || capability == "tunnel-server" {
				status, summary = serverRuntimeCheckSuccess, "PLUGIN_MANAGED"
			} else if observation := objectMapFromAny(observations[instanceID]); len(observation) > 0 {
				details["checkedAt"] = observation["checkedAt"]
				if observation["status"] == "healthy" {
					status, summary = serverRuntimeCheckSuccess, "PLUGIN_HEALTHY"
				} else if observation["status"] == "pending_configuration" {
					status, summary = serverRuntimeCheckWarning, "PLUGIN_DRIVER_CONFIGURATION_REQUIRED"
					details["state"] = "pending_configuration"
				} else {
					status, summary = serverRuntimeCheckDanger, firstNonEmptyString(stringValue(observation["errorCode"]), "PLUGIN_HEALTH_FAILED")
				}
			}
		}
		check := serverRuntimeCheck("plugin-instance-"+instanceID, status, summary)
		check["details"] = details
		checks = append(checks, check)
		if instance["status"] != "running" {
			continue
		}
		switch capability {
		case "application-deployment":
			checks = append(checks, pluginDriverCheck(instance, label, "container", []string{"docker", "docker_registry"}, components))
			if deploymentPluginRole(objectMapFromAny(instance["config"])) == "build" {
				checks = append(checks, pluginDriverCheck(instance, label, "build", []string{"jenkins"}, components))
			}
		case "gateway":
			checks = append(checks, pluginDriverCheck(instance, label, "ingress", []string{"docker", "traefik"}, components))
		case "tunnel-server":
			checks = append(checks, pluginDriverCheck(instance, label, "tunnel", []string{"docker", "frps"}, components))
		}
	}
	return checks
}

func pluginDriverCheck(instance domain.Object, label, driver string, names []string, components map[string]domain.Object) domain.Object {
	status, summary := serverRuntimeCheckSuccess, "PLUGIN_DRIVER_READY"
	failures := []string{}
	for _, name := range names {
		item := components[name]
		if item == nil {
			if name != "docker_registry" {
				status = serverRuntimeCheckWarning
				failures = append(failures, "PLUGIN_DRIVER_UNVERIFIED")
			}
			continue
		}
		if item["status"] != serverRuntimeCheckSuccess && !(name == "docker_registry" && item["status"] == serverRuntimeCheckSkipped) {
			if item["status"] == serverRuntimeCheckDanger || item["status"] == serverRuntimeCheckSkipped {
				status = serverRuntimeCheckDanger
			} else if status != serverRuntimeCheckDanger {
				status = serverRuntimeCheckWarning
			}
			failures = append(failures, stringValue(item["summary"]))
		}
	}
	state := "ready"
	if len(failures) > 0 {
		summary, state = "PLUGIN_DRIVER_UNAVAILABLE", "unavailable"
		if driver == "ingress" && components["traefik"]["summary"] == "TRAEFIK_NOT_INSTALLED" {
			status, summary, state = serverRuntimeCheckWarning, "PLUGIN_DRIVER_CONFIGURATION_REQUIRED", "pending_configuration"
		}
	}
	check := serverRuntimeCheck("plugin-driver-"+stringValue(instance["id"])+"-"+driver, status, summary)
	check["details"] = domain.Object{"pluginId": instance["pluginId"], "instanceId": instance["id"], "pluginName": label, "kind": "driver", "driver": driver, "state": state, "issues": failures}
	return check
}

// 服务器入口按已安装插件选择驱动探测；内部安装和接管预检仍可读取完整底层事实。
func (r *Runtime) managedProbeComponents(ctx context.Context, serverID string) (map[string]bool, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	components := map[string]bool{"docker": true, "swarm": true}
	for _, instance := range state.PluginInstances {
		if instance["serverId"] != serverID || instance["status"] != "running" || pluginRequiresApproval(instance) {
			continue
		}
		pkg := pluginPackage(state, stringValue(instance["packageId"]))
		manifest, decodeErr := pluginManifest(pkg)
		if decodeErr != nil || manifest.ID != instance["pluginId"] {
			continue
		}
		switch adapterCapability(manifest, pkg["builtin"] == true) {
		case "host-monitoring":
			components["agent"] = true
		case "application-deployment":
			components["docker_registry"] = true
			if deploymentPluginRole(objectMapFromAny(instance["config"])) == "build" {
				components["jenkins"] = true
			}
		case "gateway":
			components["traefik"] = true
		case "tunnel-server":
			components["frps"] = true
		}
	}
	return components, nil
}

func runtimeProbeIncludes(input ServerRuntimeExecutionInput, component string) bool {
	return input.ProbeComponents == nil || input.ProbeComponents[component]
}
