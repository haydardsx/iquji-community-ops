package application

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type dockerReleaseService struct {
	config     domain.Object
	runtime    domain.Object
	artifact   domain.Object
	env        map[string]string
	backup     string
	candidate  string
	previousID string
	wasRunning bool
}

func (r *Runtime) executeDockerContainerRelease(ctx context.Context, task domain.Task, state domain.State, plan, source, runtime domain.Object) (string, error) {
	managerID := stringValue(plan["deploymentManagerServerId"])
	if managerID == "" || plan["deploymentClusterId"] != dockerDeploymentIdentity(managerID) {
		return "", errors.New("APPLICATION_DEPLOYMENT_LOCATION_CHANGED")
	}
	server := findObject(state.Servers, managerID)
	if server == nil || !serverAvailableToProject(server, stringValue(plan["projectId"])) {
		return "", errors.New("APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT")
	}
	peer, err := r.containerPeer(ctx, state, managerID)
	if err != nil {
		return "", err
	}
	defer peer.client.Close()
	services := objectSlice(runtime["services"])
	if len(services) == 0 {
		return "", errors.New("APPLICATION_DOCKER_SERVICE_REQUIRED")
	}
	for _, service := range services {
		if stringValue(service["serverId"]) != managerID || int(numberOrDefault(service["replicas"], 1)) != 1 {
			return "", errors.New("APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED")
		}
	}
	network, err := ensureDockerApplicationNetwork(ctx, peer, task.TargetID)
	if err != nil {
		return "", err
	}
	if err := ensureDockerApplicationVolumes(ctx, peer, task.TargetID, runtime); err != nil {
		return "", err
	}
	inputs := objectSlice(plan["configSnapshot"])
	facts := objectSlice(plan["artifacts"])
	prepared := make([]dockerReleaseService, 0, len(services))
	var pinned string
	if stringValue(source["provider"]) == "image" {
		pinned = stringValue(source["image"])
	} else {
		pinned = stringValue(source["baseImage"])
	}
	if len(facts) > 0 {
		pinned = stringValue(facts[0]["baseImageDigest"])
	}
	for _, service := range services {
		slot := stringValue(service["slotKey"])
		buildValues, err := r.resolvedStageValues(ctx, inputs, "build", slot)
		if err != nil {
			return "", err
		}
		if source["provider"] == "image" && len(buildValues) > 0 {
			return "", errors.New("APPLICATION_IMAGE_BUILD_INPUT_UNSUPPORTED")
		}
		environment, err := r.resolvedStageValues(ctx, inputs, "runtime", slot)
		if err != nil {
			return "", err
		}
		artifact := findObjectBy(facts, "serviceSlotKey", slot)
		if artifact == nil {
			artifact, err = prepareContainerArtifact(ctx, peer, source, stringValue(plan["id"]), slot, pinned, buildValues)
			if err != nil {
				return "", err
			}
			artifact["serviceSlotKey"], artifact["serverId"] = slot, managerID
		} else {
			actual, inspectErr := peer.call(ctx, "docker image inspect "+shellQuote(stringValue(artifact["image"]))+" --format '{{.Id}}'", nil, "APPLICATION_RELEASE_IMAGE_UNAVAILABLE")
			if inspectErr != nil || actual != artifact["imageDigest"] {
				return "", errors.New("APPLICATION_RELEASE_IMAGE_UNAVAILABLE")
			}
		}
		if err := checkImageShells(ctx, peer, stringValue(artifact["image"]), source, runtime); err != nil {
			return "", err
		}
		if findObjectBy(facts, "serviceSlotKey", slot) == nil {
			if err := r.saveDockerReleaseArtifact(ctx, plan, artifact); err != nil {
				return "", err
			}
			facts = append(facts, artifact)
		}
		pinned = stringValue(artifact["baseImageDigest"])
		name := dockerApplicationContainerName(task.TargetID, service)
		prepared = append(prepared, dockerReleaseService{
			config: service, runtime: runtime, artifact: artifact, env: environment,
			candidate: name, backup: name + "-prev-" + routeRevision([]string{stringValue(plan["id"]), slot})[:10],
		})
	}
	if err := r.Store.MutateState(ctx, func(next *domain.State) error {
		current := findObject(next.ReleasePlans, stringValue(plan["id"]))
		if current == nil {
			return errors.New("RELEASE_PLAN_NOT_FOUND")
		}
		if err := pinReleaseLocation(next, current); err != nil {
			return err
		}
		return nil
	}); err != nil {
		return "", err
	}
	rollback := func(cause error) (string, error) {
		if restoreErr := restoreDockerReleaseServices(ctx, peer, task.TargetID, stringValue(plan["id"]), prepared); restoreErr != nil {
			return "单机 Docker 发布失败，回滚状态需要检查", errors.Join(cause, restoreErr)
		}
		return "单机 Docker 发布未通过检查，已恢复原容器", cause
	}
	for index := range prepared {
		item := &prepared[index]
		stable, err := inspectDockerNamedContainer(ctx, peer, item.candidate)
		if err != nil {
			return rollback(err)
		}
		if stable != nil && !dockerContainerOwnedBy(stable, task.TargetID, stringValue(item.config["slotKey"])) {
			return rollback(errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH"))
		}
		if stable != nil && dockerContainerReleasePlan(stable) != stringValue(plan["id"]) {
			if generationRelease(runtime) {
				return rollback(errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH"))
			}
			backup, err := inspectDockerNamedContainer(ctx, peer, item.backup)
			if err != nil {
				return rollback(err)
			}
			if backup != nil {
				return rollback(errors.New("APPLICATION_DOCKER_RELEASE_RECOVERY_REQUIRED"))
			}
			item.previousID = stringValue(stable["Id"])
			if !applicationResourceName.MatchString(item.previousID) {
				return rollback(errors.New("APPLICATION_CONTAINER_ID_INVALID"))
			}
			item.wasRunning = containerRunning(stable)
			if item.wasRunning {
				if _, err := peer.call(ctx, "docker stop --time 10 "+shellQuote(item.previousID), nil, "APPLICATION_DOCKER_CONTAINER_STOP_FAILED"); err != nil {
					return rollback(err)
				}
			}
			if _, err := peer.call(ctx, "docker rename "+shellQuote(item.previousID)+" "+shellQuote(item.backup), nil, "APPLICATION_DOCKER_CONTAINER_RENAME_FAILED"); err != nil {
				return rollback(err)
			}
			stable = nil
		}
		if stable == nil {
			created, err := createDockerApplicationContainer(ctx, peer, *item, task.TargetID, stringValue(plan["id"]), network)
			if err != nil {
				return rollback(err)
			}
			if created == "" {
				return rollback(errors.New("APPLICATION_DOCKER_CONTAINER_CREATE_FAILED"))
			}
		}
		if _, err := peer.call(ctx, "docker start "+shellQuote(item.candidate), nil, "APPLICATION_DOCKER_CONTAINER_START_FAILED"); err != nil {
			// 重试可能命中已启动的候选容器，读取实际运行状态后再决定是否回滚。
			current, readErr := inspectDockerNamedContainer(ctx, peer, item.candidate)
			if readErr != nil || current == nil || objectMapFromAny(current["State"])["Running"] != true {
				return rollback(err)
			}
		}
		if err := waitDockerApplicationContainer(ctx, peer, item.candidate, task.TargetID, stringValue(item.config["slotKey"])); err != nil {
			return rollback(err)
		}
		if err := runDockerApplicationInitialization(ctx, peer, item.candidate, runtime); err != nil {
			return rollback(err)
		}
	}
	if err := r.completeGeneration(ctx, task, plan); err != nil {
		if generationRelease(runtime) {
			// 保留候选代以便重新检查或显式清理，旧代仍继续运行。
			return "候选容器未通过就绪核验，原容器继续运行", err
		}
		return rollback(err)
	}
	for _, item := range prepared {
		if generationRelease(runtime) {
			break
		}
		backup, err := inspectDockerNamedContainer(ctx, peer, item.backup)
		if err != nil {
			return "单机 Docker 发布已运行，但旧容器清理状态需要检查", err
		}
		if backup != nil {
			if !dockerContainerOwnedBy(backup, task.TargetID, stringValue(item.config["slotKey"])) {
				return "", errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH")
			}
			if _, err := peer.call(ctx, "docker rm "+shellQuote(item.backup), nil, "APPLICATION_DOCKER_CONTAINER_CLEANUP_FAILED"); err != nil {
				return "单机 Docker 发布已运行，但旧容器清理状态需要检查", err
			}
		}
	}
	if err := r.finalizeContainerRelease(ctx, task.TargetID, stringValue(plan["id"])); err != nil {
		return "单机 Docker 容器已启动，保存发布事实失败", err
	}
	return "单机 Docker 容器已启动并通过健康检查", nil
}

// 新代独立命名，后续维护发布复用当前代的物理名称。
func dockerApplicationContainerName(applicationID string, service domain.Object) string {
	name := "iquops-" + applicationID + "-" + stringValue(service["slotKey"])
	if id := stringValue(service["dockerGeneration"]); id != "" {
		name += "-g-" + id
	}
	return name
}

func dockerApplicationNetworkName(applicationID string) string {
	return "iquops-app-" + applicationID
}

func dockerContainerOwnedBy(container domain.Object, applicationID, slot string) bool {
	labels := objectMapFromAny(objectMapFromAny(container["Config"])["Labels"])
	return labels["iquops.owner"] == "iquops" && labels["iquops.runtime-kind"] == runtimeKindDocker && labels["iquops.application-id"] == applicationID && labels["iquops.service-slot"] == slot
}

func dockerContainerReleasePlan(container domain.Object) string {
	return stringValue(objectMapFromAny(objectMapFromAny(container["Config"])["Labels"])["iquops.release-plan"])
}

func ensureDockerApplicationNetwork(ctx context.Context, peer containerPeer, applicationID string) (string, error) {
	if !applicationResourceName.MatchString(applicationID) {
		return "", errors.New("APPLICATION_DOCKER_NETWORK_NAME_INVALID")
	}
	name := dockerApplicationNetworkName(applicationID)
	raw, err := peer.call(ctx, "docker network inspect "+shellQuote(name)+" --format '{{json .}}' 2>/dev/null || docker info >/dev/null", nil, "APPLICATION_DOCKER_NETWORK_QUERY_FAILED")
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(raw) != "" {
		var network domain.Object
		if json.Unmarshal([]byte(raw), &network) != nil || stringValue(network["Driver"]) != "bridge" || objectMapFromAny(network["Labels"])["iquops.owner"] != "iquops" || objectMapFromAny(network["Labels"])["iquops.application-id"] != applicationID {
			return "", errors.New("APPLICATION_DOCKER_NETWORK_OWNERSHIP_MISMATCH")
		}
		return name, nil
	}
	body, _ := json.Marshal(domain.Object{"Name": name, "Driver": "bridge", "CheckDuplicate": true, "Attachable": true, "Labels": domain.Object{"iquops.owner": "iquops", "iquops.application-id": applicationID}})
	result, err := dockerEngineRequest(ctx, peer, "POST", "/networks/create", body, "APPLICATION_DOCKER_NETWORK_CREATE_FAILED")
	if err != nil {
		return "", err
	}
	var created domain.Object
	if json.Unmarshal([]byte(result), &created) != nil || stringValue(created["Id"]) == "" {
		return "", errors.New("APPLICATION_DOCKER_NETWORK_CREATE_FAILED")
	}
	return name, nil
}

func ensureDockerApplicationVolumes(ctx context.Context, peer containerPeer, applicationID string, runtime domain.Object) error {
	volumes := objectSlice(runtime["volumes"])
	if len(volumes) == 0 {
		return nil
	}
	list, err := peer.call(ctx, "docker volume ls --format '{{.Name}}'", nil, "APPLICATION_VOLUME_QUERY_FAILED")
	if err != nil {
		return err
	}
	containers, err := peer.call(ctx, "docker ps -aq --filter "+shellQuote("label=iquops.owner=iquops")+" --filter "+shellQuote("label=iquops.application-id="+applicationID), nil, "APPLICATION_CONTAINERS_QUERY_FAILED")
	if err != nil {
		return err
	}
	for _, volume := range volumes {
		name := physicalVolumeName(applicationID, stringValue(volume["name"]))
		if !containsString(strings.Fields(list), name) {
			if strings.TrimSpace(containers) != "" {
				return errors.New("APPLICATION_VOLUME_MISSING")
			}
			if _, err := peer.call(ctx, "docker volume create --driver local --label iquops.owner=iquops --label "+shellQuote("iquops.application-id="+applicationID)+" "+shellQuote(name), nil, "APPLICATION_VOLUME_CREATE_FAILED"); err != nil {
				return err
			}
		}
		raw, err := peer.call(ctx, "docker volume inspect "+shellQuote(name)+" --format '{{json .}}'", nil, "APPLICATION_VOLUME_QUERY_FAILED")
		if err != nil {
			return err
		}
		var actual struct {
			Name, Driver, Scope string
			Labels              map[string]string
			Options             map[string]string
		}
		if json.Unmarshal([]byte(raw), &actual) != nil || actual.Name != name || actual.Driver != "local" || actual.Scope != "local" || len(actual.Options) != 0 || actual.Labels["iquops.owner"] != "iquops" || actual.Labels["iquops.application-id"] != applicationID {
			return errors.New("APPLICATION_VOLUME_OWNERSHIP_MISMATCH")
		}
	}
	return nil
}

func (r *Runtime) saveDockerReleaseArtifact(ctx context.Context, plan, artifact domain.Object) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		current := findObject(state.ReleasePlans, stringValue(plan["id"]))
		if current == nil {
			return errors.New("RELEASE_PLAN_NOT_FOUND")
		}
		stored := objectSlice(current["artifacts"])
		if findObjectBy(stored, "serviceSlotKey", stringValue(artifact["serviceSlotKey"])) == nil {
			current["artifacts"] = append(stored, cloneObject(artifact))
		}
		current["updatedAt"] = domain.Now()
		return nil
	})
}

func dockerEngineRequest(ctx context.Context, peer containerPeer, method, path string, payload []byte, code string) (string, error) {
	command := "curl --fail --silent --show-error --max-time 30 --unix-socket /var/run/docker.sock -X " + method + " -H 'Content-Type: application/json' --data-binary @- " + shellQuote("http://localhost"+path)
	return peer.call(ctx, command, payload, code)
}

func inspectDockerNamedContainer(ctx context.Context, peer containerPeer, name string) (domain.Object, error) {
	if !applicationResourceName.MatchString(name) {
		return nil, errors.New("APPLICATION_CONTAINER_ID_INVALID")
	}
	raw, err := peer.call(ctx, "docker inspect "+shellQuote(name)+" 2>/dev/null || docker info >/dev/null", nil, "APPLICATION_CONTAINERS_QUERY_FAILED")
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(raw) == "" || strings.TrimSpace(raw) == "[]" {
		return nil, nil
	}
	var rows []domain.Object
	if json.Unmarshal([]byte(raw), &rows) != nil || len(rows) != 1 {
		return nil, errors.New("APPLICATION_CONTAINERS_QUERY_FAILED")
	}
	return rows[0], nil
}

func createDockerApplicationContainer(ctx context.Context, peer containerPeer, item dockerReleaseService, applicationID, planID, network string) (string, error) {
	body, err := dockerApplicationContainerBody(item, applicationID, planID, network)
	if err != nil {
		return "", err
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return "", errors.New("APPLICATION_DOCKER_CONTAINER_CREATE_FAILED")
	}
	result, err := dockerEngineRequest(ctx, peer, "POST", "/containers/create?name="+url.QueryEscape(item.candidate), payload, "APPLICATION_DOCKER_CONTAINER_CREATE_FAILED")
	if err != nil {
		return "", err
	}
	var created struct{ ID string }
	if json.Unmarshal([]byte(result), &created) != nil || created.ID == "" {
		return "", errors.New("APPLICATION_DOCKER_CONTAINER_CREATE_FAILED")
	}
	return created.ID, nil
}

func dockerApplicationContainerBody(item dockerReleaseService, applicationID, planID, network string) (domain.Object, error) {
	image := stringValue(item.artifact["image"])
	if !validImageReference(image) && !applicationResourceName.MatchString(image) {
		return nil, errors.New("APPLICATION_RELEASE_IMAGE_UNAVAILABLE")
	}
	body, err := dockerApplicationContainerSpec(item, applicationID, planID, network)
	if err != nil {
		return nil, err
	}
	body["Image"] = image
	return body, nil
}

func dockerApplicationContainerSpec(item dockerReleaseService, applicationID, planID, network string) (domain.Object, error) {
	slot, serviceName := stringValue(item.config["slotKey"]), stringValue(item.config["serviceName"])
	labels := domain.Object{"iquops.owner": "iquops", "iquops.application-id": applicationID, "iquops.runtime-kind": runtimeKindDocker, "iquops.service-slot": slot, "iquops.service-name": serviceName, "iquops.release-plan": planID}
	config := item.runtime
	ports := configuredServicePorts(config)
	exposed := domain.Object{}
	portBindings := domain.Object{}
	for _, port := range ports {
		name, protocol, target := stringValue(port["name"]), stringValue(port["protocol"]), int(numberValue(port["targetPort"]))
		if target < 1 || target > 65535 || !portName.MatchString(name) {
			return nil, errors.New("APPLICATION_PORT_INVALID")
		}
		labels["iquops.port."+name] = protocol + "/" + strconv.Itoa(target)
		transport := protocol
		if transport == "http" {
			transport = "tcp"
		}
		key := strconv.Itoa(target) + "/" + transport
		exposed[key] = domain.Object{}
		published := int(numberValue(port["publishedPort"]))
		if published > 0 {
			portBindings[key] = []domain.Object{{"HostPort": strconv.Itoa(published)}}
		}
	}
	env := make([]string, 0, len(item.env))
	for key, value := range item.env {
		if !applicationVariableName.MatchString(key) || strings.ContainsRune(value, 0) {
			return nil, errors.New("APPLICATION_VARIABLE_VALUE_INVALID")
		}
		env = append(env, key+"="+value)
	}
	sort.Strings(env)
	body := domain.Object{"Labels": labels, "Env": env, "ExposedPorts": exposed}
	if command, ok := stringArguments(config["command"]); ok {
		if config["shellEntrypoint"] == true {
			body["Entrypoint"], body["Cmd"] = command[:2], command[2:]
		} else {
			body["Cmd"] = command
		}
	}
	if health, ok := stringArguments(config["healthCommand"]); ok {
		body["Healthcheck"] = domain.Object{"Test": append([]string{"CMD"}, health...), "Interval": int64(10 * time.Second), "Timeout": int64(5 * time.Second), "StartPeriod": int64(30 * time.Second), "Retries": 3}
	}
	binds := []string{}
	for _, volume := range objectSlice(config["volumes"]) {
		binds = append(binds, physicalVolumeName(applicationID, stringValue(volume["name"]))+":"+stringValue(volume["target"]))
	}
	body["HostConfig"] = domain.Object{"Binds": binds, "PortBindings": portBindings, "RestartPolicy": domain.Object{"Name": "unless-stopped"}, "LogConfig": domain.Object{"Type": "json-file", "Config": domain.Object{"max-size": "10m", "max-file": "3"}}}
	body["NetworkingConfig"] = domain.Object{"EndpointsConfig": domain.Object{network: domain.Object{"Aliases": []string{serviceName}}}}
	return body, nil
}

func waitDockerApplicationContainer(ctx context.Context, peer containerPeer, name, applicationID, slot string) error {
	verifyCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		container, err := inspectDockerNamedContainer(verifyCtx, peer, name)
		if err != nil {
			return err
		}
		if container == nil {
			return errors.New("APPLICATION_DOCKER_CONTAINER_QUERY_FAILED")
		}
		input := ApplicationServiceInput{ApplicationID: applicationID, Server: domain.Object{"id": "local"}}
		service, err := inspectDockerApplicationContainer(input, container, map[string]ApplicationServiceTarget{slot: {ServiceSlotKey: slot}})
		if err != nil {
			return err
		}
		if service.HealthStatus == "unhealthy" {
			return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
		}
		if service.RunningReplicas == 1 && (service.HealthStatus == "" || service.HealthStatus == "healthy") {
			return nil
		}
		if !containerRunning(container) && stringValue(objectMapFromAny(container["State"])["Status"]) != "created" {
			return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
		}
		select {
		case <-verifyCtx.Done():
			return errors.New("APPLICATION_RELEASE_HEALTH_TIMEOUT")
		case <-ticker.C:
		}
	}
}

func containerRunning(container domain.Object) bool {
	return objectMapFromAny(container["State"])["Running"] == true
}

func runDockerApplicationInitialization(ctx context.Context, peer containerPeer, name string, runtime domain.Object) error {
	for _, key := range []string{"initializeCommand", "healthCommand"} {
		command, ok := stringArguments(runtime[key])
		if !ok {
			continue
		}
		if _, err := peer.call(ctx, "docker exec "+shellQuote(name)+" "+shellQuotedArguments(command)+" >/dev/null 2>&1", nil, "APPLICATION_INITIALIZATION_FAILED"); err != nil {
			return err
		}
	}
	return nil
}

func restoreDockerReleaseServices(ctx context.Context, peer containerPeer, applicationID, planID string, services []dockerReleaseService) error {
	// 发布取消后仍需有界地恢复现场。逆序处理多个槽位，未切换的槽位无需恢复。
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 90*time.Second)
	defer cancel()
	var first error
	for index := len(services) - 1; index >= 0; index-- {
		item := services[index]
		stable, err := inspectDockerNamedContainer(ctx, peer, item.candidate)
		if err != nil {
			first = errors.Join(first, err)
			continue
		}
		if stable != nil && !dockerContainerOwnedBy(stable, applicationID, stringValue(item.config["slotKey"])) {
			first = errors.Join(first, errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH"))
			continue
		}
		if stable != nil && dockerContainerReleasePlan(stable) == planID {
			id := stringValue(stable["Id"])
			if !applicationResourceName.MatchString(id) {
				first = errors.Join(first, errors.New("APPLICATION_CONTAINER_ID_INVALID"))
				continue
			}
			if containerRunning(stable) {
				_, err = peer.call(ctx, "docker stop --time 10 "+shellQuote(id), nil, "APPLICATION_DOCKER_CONTAINER_STOP_FAILED")
			}
			if err == nil {
				_, err = peer.call(ctx, "docker rm "+shellQuote(id), nil, "APPLICATION_DOCKER_CONTAINER_CLEANUP_FAILED")
			}
			if err != nil {
				first = errors.Join(first, err)
				continue
			}
			stable = nil
		}
		if item.previousID == "" {
			continue
		}
		if stable == nil {
			backup, err := inspectDockerNamedContainer(ctx, peer, item.backup)
			if err != nil {
				first = errors.Join(first, err)
				continue
			}
			if backup == nil || backup["Id"] != item.previousID || !dockerContainerOwnedBy(backup, applicationID, stringValue(item.config["slotKey"])) {
				first = errors.Join(first, errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH"))
				continue
			}
			if _, err := peer.call(ctx, "docker rename "+shellQuote(item.previousID)+" "+shellQuote(item.candidate), nil, "APPLICATION_DOCKER_CONTAINER_RENAME_FAILED"); err != nil {
				first = errors.Join(first, err)
				continue
			}
			stable = backup
		}
		if stable["Id"] != item.previousID {
			first = errors.Join(first, errors.New("APPLICATION_CONTAINER_OWNERSHIP_MISMATCH"))
			continue
		}
		if item.wasRunning && !containerRunning(stable) {
			if _, err := peer.call(ctx, "docker start "+shellQuote(item.previousID), nil, "APPLICATION_DOCKER_CONTAINER_START_FAILED"); err != nil {
				first = errors.Join(first, err)
			}
		}
	}
	return first
}
