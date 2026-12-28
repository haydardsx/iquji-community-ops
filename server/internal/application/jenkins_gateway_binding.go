package application

import (
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 新入口消费本机已登记的网关能力，发现底层转发组件不等于获得插件使用权。
func jenkinsAccessGateway(state domain.State, serverID, gatewayID string) (domain.Object, error) {
	if gatewayID != serverID {
		return nil, errors.New("JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED")
	}
	return readyGatewayInstance(state, gatewayID)
}

func readyGatewayInstance(state domain.State, gatewayID string) (domain.Object, error) {
	server := findObject(state.Servers, gatewayID)
	var instance domain.Object
	for _, candidate := range state.PluginInstances {
		if candidate["serverId"] == gatewayID && candidate["pluginId"] == "iquops-tinyslb" {
			instance = candidate
			break
		}
	}
	if server == nil || instance == nil || tinySLBSocket(server) != pluginRemoteRoot(instance)+"/rpc/plugin.sock" {
		return nil, errors.New("GATEWAY_NOT_INSTALLED")
	}
	if pluginRequiresApproval(instance) || instance["status"] != "running" || serverRuntimeMetrics(server)["ssh"] == false {
		return nil, errors.New("GATEWAY_INSTANCE_UNAVAILABLE")
	}
	if health := stringValue(objectMapFromAny(instance["health"])["status"]); health != "" && health != "healthy" {
		return nil, errors.New("GATEWAY_INSTANCE_UNAVAILABLE")
	}
	manifest, err := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
	if err != nil || !slices.Contains(manifest.Capabilities, "gateway") {
		return nil, errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
	}
	driver := firstNonEmptyString(stringValue(objectMapFromAny(instance["config"])["driver"]), "traefik")
	if !slices.Contains(manifest.Capabilities, "ingress-"+driver) {
		return nil, errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
	}
	for _, dependency := range pluginEnvironmentBindings(state, instance) {
		if dependency["status"] != "ready" {
			return nil, errors.New("GATEWAY_INSTANCE_UNAVAILABLE")
		}
	}
	return instance, nil
}

// 待确认任务冻结实例身份，不能在等待或重试期间改用新安装的实例。
func (r *Runtime) jenkinsTaskBinding(state domain.State, task domain.Task) (domain.Object, error) {
	binding, err := r.jenkinsAccessBinding(state, task.TargetID, stringValue(task.Payload["domainId"]), stringValue(task.Payload["gatewayServerId"]))
	if err != nil {
		return nil, err
	}
	if task.Payload["gatewayInstanceId"] == nil || task.Payload["gatewayInstanceId"] != binding["gatewayInstanceId"] {
		return nil, errors.New("GATEWAY_INSTANCE_CHANGED")
	}
	return binding, nil
}
