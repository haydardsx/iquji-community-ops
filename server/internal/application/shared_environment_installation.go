package application

import (
	"context"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 只有本次创建或加入的节点与复探测的节点一致，才把来源与运行状态一同写入。
func (r *Runtime) refreshInstalledSwarm(ctx context.Context, input ServerRuntimeExecutionInput, created domain.Object) error {
	probe, err := r.ServerRuntimeExecutor.ProbeServerRuntime(ctx, input)
	if err != nil {
		return err
	}
	verifyErr := verifySwarmInstallProbe(probe, input.SwarmMode)
	kind := ""
	installed := objectMapFromAny(created["metrics"])
	metrics := objectMapFromAny(probe["metrics"])
	if verifyErr == nil && installed["swarmRole"] == input.SwarmMode && sameSwarmInstallation(installed, metrics) {
		kind = "swarm-init"
		if input.SwarmMode == "worker" {
			kind = "swarm-join"
		}
	}
	if err = r.applyServerRuntimeProbeWithInstallation(ctx, stringValue(input.Server["id"]), probe, kind); err != nil {
		return err
	}
	return verifyErr
}

func sameSwarmInstallation(record, metrics domain.Object) bool {
	return stringValue(record["swarmClusterId"]) != "" && record["swarmClusterId"] == metrics["swarmClusterId"] &&
		stringValue(record["swarmNodeId"]) != "" && record["swarmNodeId"] == metrics["swarmNodeId"]
}

// 失联和权限不足都不代表卸载。只在明确缺失或确认身份变化时丢弃旧记录。
func reconcileEnvironmentInstallation(server, metrics domain.Object, kind string) {
	if server == nil || metrics["ssh"] == false {
		return
	}
	environment := objectMapFromAny(server["sharedEnvironment"])
	if metrics["dockerStatus"] == "missing" && metrics["docker"] == false {
		delete(environment, "docker")
		delete(environment, "swarm")
	} else if kind == "ops" && metrics["docker"] == true && metrics["dockerStatus"] == "ready" {
		environment["docker"] = domain.Object{"kind": kind, "installedAt": domain.Now()}
		delete(environment, "swarm")
	}
	if len(environment) > 0 {
		server["sharedEnvironment"] = environment
	} else {
		delete(server, "sharedEnvironment")
	}
	if checkedAt := stringValue(metrics["swarmCheckedAt"]); checkedAt != "" {
		clearSupersededSwarmInstallation(server, checkedAt)
		recordVerifiedSwarmInstallation(server, metrics, kind, checkedAt)
	}
}

func clearSupersededSwarmInstallation(server domain.Object, checkedAt string) {
	current := serverRuntimeMetrics(server)
	environment := objectMapFromAny(server["sharedEnvironment"])
	if checkedAt == "" || current["swarmCheckedAt"] != checkedAt || environment["swarm"] == nil {
		return
	}
	previous := objectMapFromAny(environment["swarm"])
	if current["swarmVerificationStatus"] == "not_joined" || current["swarmVerificationStatus"] == "verified" && !sameSwarmInstallation(previous, current) {
		delete(environment, "swarm")
		if len(environment) == 0 {
			delete(server, "sharedEnvironment")
		}
	}
}

// 复核结束前可能已有更新的观测。只补记同一已核验身份的来源，不回写较早的状态。
func recordVerifiedSwarmInstallation(server, metrics domain.Object, kind, checkedAt string) {
	if kind != "swarm-init" && kind != "swarm-join" {
		return
	}
	current := serverRuntimeMetrics(server)
	if current["swarmVerificationStatus"] != "verified" || !sameSwarmInstallation(metrics, current) ||
		!observedAfter(checkedAt, stringValue(current["swarmAbsentAt"])) {
		return
	}
	environment := objectMapFromAny(server["sharedEnvironment"])
	if !sameSwarmInstallation(objectMapFromAny(environment["swarm"]), current) {
		environment["swarm"] = domain.Object{"kind": kind, "installedAt": domain.Now(), "swarmClusterId": current["swarmClusterId"], "swarmNodeId": current["swarmNodeId"]}
		server["sharedEnvironment"] = environment
	}
}

func environmentInstallationSource(server domain.Object, component string) domain.Object {
	metrics := serverRuntimeMetrics(server)
	record := objectMapFromAny(objectMapFromAny(server["sharedEnvironment"])[component])
	installedAt := stringValue(record["installedAt"])
	if !observedAfter(installedAt, "") || sharedEnvironmentStatus(metrics, component) == "missing" {
		return nil
	}
	kind := stringValue(record["kind"])
	switch component {
	case "docker":
		if kind != "ops" {
			return nil
		}
	case "swarm":
		if (kind != "swarm-init" && kind != "swarm-join") || !sameSwarmInstallation(record, metrics) {
			return nil
		}
	default:
		return nil
	}
	return domain.Object{"kind": kind, "installedAt": installedAt}
}
