package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const (
	runtimeKindSwarm  = "swarm"
	runtimeKindDocker = "docker"
)

func configuredRuntimeKind(config domain.Object) string {
	return stringValue(config["runtimeKind"])
}

func validateRuntimeKind(config domain.Object) error {
	switch configuredRuntimeKind(config) {
	case runtimeKindDocker, runtimeKindSwarm:
		return nil
	default:
		return errors.New("APPLICATION_RUNTIME_KIND_INVALID")
	}
}

func dockerDeploymentIdentity(serverID string) string {
	return "docker:" + serverID
}

func sourceKindForProvider(provider string) string {
	switch provider {
	case "git":
		return "git"
	case "image":
		return "image"
	default:
		return "package"
	}
}

func deploymentIdentity(state domain.State, config domain.Object) string {
	if configuredRuntimeKind(config) == runtimeKindDocker {
		return dockerDeploymentIdentity(stringValue(config["deploymentManagerServerId"]))
	}
	manager := findObject(state.Servers, stringValue(config["deploymentManagerServerId"]))
	return stringValue(serverRuntimeMetrics(manager)["swarmClusterId"])
}
