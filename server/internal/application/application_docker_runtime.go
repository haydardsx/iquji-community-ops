package application

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 仅排除已登记的候选代和保留代，避免将未知的同槽位容器误当成已知旧代。
func inactiveDockerContainers(app domain.Object) map[string]bool {
	inactive := map[string]bool{}
	generations := objectMapFromAny(app["deploymentGenerations"])
	for _, key := range []string{"pending", "previous"} {
		for _, service := range objectSlice(objectMapFromAny(generations[key])["services"]) {
			inactive[dockerApplicationContainerName(stringValue(app["id"]), service)] = true
		}
	}
	return inactive
}

func inspectDockerApplicationContainers(ctx context.Context, remote applicationServiceRemote, input ApplicationServiceInput) (ApplicationRuntimeSnapshot, error) {
	snapshot := ApplicationRuntimeSnapshot{
		RuntimeKind: runtimeKindDocker, DeploymentManagerServerID: stringValue(input.Server["id"]),
		DeploymentClusterID: dockerDeploymentIdentity(stringValue(input.Server["id"])),
		Availability:        "available", Status: "not_deployed", CheckedAt: domain.Now(), Services: []ApplicationServiceState{},
	}
	if !applicationResourceName.MatchString(input.ApplicationID) {
		return snapshot, errors.New("APPLICATION_SERVICE_OWNERSHIP_MISMATCH")
	}
	command := "docker ps -aq --filter " + shellQuote("label=iquops.owner=iquops") +
		" --filter " + shellQuote("label=iquops.application-id="+input.ApplicationID) +
		" --filter " + shellQuote("label=iquops.runtime-kind=docker")
	ids, truncated, err := remote.Run(ctx, command, 65536)
	if err != nil || truncated {
		return snapshot, errors.New("APPLICATION_CONTAINERS_QUERY_FAILED")
	}
	if strings.TrimSpace(ids) == "" {
		snapshot.Availability = "not_deployed"
		return snapshot, nil
	}
	for _, id := range strings.Fields(ids) {
		if !applicationResourceName.MatchString(id) {
			return snapshot, errors.New("APPLICATION_CONTAINER_ID_INVALID")
		}
	}
	output, truncated, err := remote.Run(ctx, "docker inspect "+shellQuotedWords(strings.Fields(ids)), 4*1024*1024)
	if err != nil || truncated {
		return snapshot, errors.New("APPLICATION_CONTAINERS_QUERY_FAILED")
	}
	var containers []domain.Object
	if json.Unmarshal([]byte(output), &containers) != nil {
		return snapshot, errors.New("APPLICATION_CONTAINERS_QUERY_FAILED")
	}
	configured := map[string]ApplicationServiceTarget{}
	for _, target := range input.Services {
		configured[target.ServiceSlotKey] = target
	}
	for _, container := range containers {
		name := strings.TrimPrefix(stringValue(container["Name"]), "/")
		if input.InactiveDockerContainers[name] || strings.Contains(name, "-prev-") {
			continue
		}
		state, err := inspectDockerApplicationContainer(input, container, configured)
		if err != nil {
			return snapshot, err
		}
		snapshot.Services = append(snapshot.Services, state)
	}
	snapshot.CheckedAt = domain.Now()
	snapshot.Status = applicationRuntimeStatus(snapshot.Services)
	if len(snapshot.Services) == 0 {
		snapshot.Availability = "not_deployed"
	}
	return snapshot, nil
}

func inspectDockerApplicationContainer(input ApplicationServiceInput, container domain.Object, configured map[string]ApplicationServiceTarget) (ApplicationServiceState, error) {
	config := objectMapFromAny(container["Config"])
	labels := objectMapFromAny(config["Labels"])
	id := stringValue(container["Id"])
	serviceName := stringValue(labels["iquops.service-name"])
	slot := stringValue(labels["iquops.service-slot"])
	if labels["iquops.owner"] != "iquops" || labels["iquops.application-id"] != input.ApplicationID || labels["iquops.runtime-kind"] != runtimeKindDocker || id == "" || !applicationResourceName.MatchString(slot) || serviceName == "" {
		return ApplicationServiceState{}, errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH")
	}
	containerState := objectMapFromAny(container["State"])
	startedAt := stringValue(containerState["StartedAt"])
	health := stringValue(objectMapFromAny(containerState["Health"])["Status"])
	running := containerState["Running"] == true
	serverID := stringValue(input.Server["id"])
	service := ApplicationServiceState{
		ServiceSlotKey: slot, ServiceID: id, ServiceName: serviceName, ServerID: serverID,
		ExpectedReplicas: 1, DesiredReplicas: 0, RunningReplicas: 0,
		HealthStatus: health, StartedAt: startedAt, Tasks: []ApplicationServiceTask{},
		Environment: objectStringSlice(config["Env"]), LogDriver: stringValue(objectMapFromAny(objectMapFromAny(container["HostConfig"])["LogConfig"])["Type"]),
	}
	if target, ok := configured[slot]; ok {
		service.ExpectedReplicas = target.Replicas
		if service.ExpectedReplicas <= 0 {
			service.ExpectedReplicas = 1
		}
		if target.ServiceName != "" && target.ServiceName != serviceName {
			return service, errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH")
		}
	}
	if running {
		service.DesiredReplicas, service.RunningReplicas = 1, 1
		service.Tasks = append(service.Tasks, ApplicationServiceTask{ID: id, Status: "running", ServerID: serverID})
	} else {
		status := firstNonEmptyString(stringValue(containerState["Status"]), "stopped")
		service.Tasks = append(service.Tasks, ApplicationServiceTask{ID: id, Status: status, ServerID: serverID})
	}
	service.Ports = observedDockerPorts(labels, objectMapFromAny(objectMapFromAny(container["NetworkSettings"])["Ports"]))
	return service, nil
}

func observedDockerPorts(labels, bindings domain.Object) []domain.Object {
	result := []domain.Object{}
	for key, raw := range labels {
		name, isPort := strings.CutPrefix(key, "iquops.port.")
		if !isPort || !portName.MatchString(name) {
			continue
		}
		protocol, targetText, ok := strings.Cut(stringValue(raw), "/")
		target, err := strconv.Atoi(targetText)
		if !ok || err != nil || target < 1 || target > 65535 || (protocol != "http" && protocol != "tcp" && protocol != "udp") {
			continue
		}
		port := domain.Object{"name": name, "protocol": protocol, "containerPort": target}
		transport := protocol
		if transport == "http" {
			transport = "tcp"
		}
		for _, binding := range objectSlice(bindings[strconv.Itoa(target)+"/"+transport]) {
			published, parseErr := strconv.Atoi(stringValue(binding["HostPort"]))
			if parseErr == nil && published > 0 && published <= 65535 {
				port["publishedPort"] = published
				break
			}
		}
		result = append(result, port)
	}
	return result
}

func dockerApplicationLogs(ctx context.Context, remote applicationServiceRemote, input ApplicationServiceInput, slot string) (ApplicationServiceLogs, error) {
	result := ApplicationServiceLogs{Availability: "available", CheckedAt: domain.Now(), Items: []ApplicationServiceLog{}}
	snapshot, err := inspectDockerApplicationContainers(ctx, remote, input)
	if err != nil {
		return result, err
	}
	if len(snapshot.Services) == 0 {
		result.Availability, result.UnavailableReason = "not_deployed", "APPLICATION_NOT_DEPLOYED"
		return result, nil
	}
	var target *ApplicationServiceState
	for index := range snapshot.Services {
		service := &snapshot.Services[index]
		if service.ServiceSlotKey == slot || slot == "" && len(snapshot.Services) == 1 {
			if target != nil {
				return result, errors.New("APPLICATION_LOG_SERVICE_REQUIRED")
			}
			target = service
		}
	}
	if target == nil {
		return result, errors.New("APPLICATION_LOG_SERVICE_REQUIRED")
	}
	if target.LogDriver != "" && target.LogDriver != "json-file" && target.LogDriver != "journald" {
		return result, errors.New("APPLICATION_LOG_DRIVER_UNSUPPORTED")
	}
	command := "docker logs --timestamps --tail " + strconv.Itoa(applicationLogMaxLines) + " --since " + applicationContainerLogSince + " " + shellQuote(target.ServiceID)
	output, truncated, err := remote.RunLogs(ctx, command, applicationLogMaxBytes)
	if err != nil {
		if strings.Contains(output, "does not support reading") || strings.Contains(output, "configured logging driver") {
			return result, errors.New("APPLICATION_LOG_DRIVER_UNSUPPORTED")
		}
		return result, errors.New("APPLICATION_LOG_READ_FAILED")
	}
	result.Items, result.Truncated = parseApplicationServiceLogs(output, *target, input.LogSecrets, truncated)
	for index := range result.Items {
		result.Items[index].Source = runtimeKindDocker
	}
	result.CheckedAt = domain.Now()
	boundApplicationServiceLogResponse(&result)
	return result, nil
}
