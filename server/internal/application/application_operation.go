package application

import (
	"context"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// applicationOperationActive 将应用及其发布计划的互斥范围合并到同一个应用。
func applicationOperationActive(state domain.State, applicationID string) *domain.Task {
	for _, task := range state.Tasks {
		plan := objectMapFromAny(task.Payload["plan"])
		templateAsset := task.Action == templateInstallAction && (task.TargetID == applicationID || plan["applicationId"] == applicationID)
		if domain.IsTaskActive(task.Status) && (taskApplicationID(state, task) == applicationID || templateAsset) || swarmMaintenanceBlocksTask(task) && applicationUsesSwarmServer(state, applicationID, task.TargetID) {
			copy := task
			return &copy
		}
	}
	return nil
}

func taskApplicationID(state domain.State, task domain.Task) string {
	switch task.TargetKind {
	case "application_asset":
		if task.Action == templateInstallAction {
			return stringValue(objectMapFromAny(task.Payload["plan"])["deploymentId"])
		}
	case "application":
		return task.TargetID
	case "release_plan":
		if plan := findObject(state.ReleasePlans, task.TargetID); plan != nil {
			return stringValue(plan["applicationId"])
		}
	}
	return stringValue(task.Payload["applicationId"])
}

func (r *Runtime) CreateApplicationOperation(ctx context.Context, applicationID, operation string, removeVolumes bool, serviceSlotKeys ...string) (domain.Task, error) {
	if removeVolumes {
		return domain.Task{}, errors.New("APPLICATION_VOLUME_REMOVAL_UNSUPPORTED")
	}
	if operation != "start" && operation != "stop" && operation != "restart" && operation != "uninstall" {
		return domain.Task{}, errors.New("APPLICATION_ACTION_UNSUPPORTED")
	}
	if len(serviceSlotKeys) > 1 {
		return domain.Task{}, errors.New("APPLICATION_SERVICE_SLOT_INVALID")
	}
	serviceSlotKey := ""
	if len(serviceSlotKeys) == 1 {
		serviceSlotKey = strings.TrimSpace(serviceSlotKeys[0])
		if serviceSlotKey != "" && operation == "uninstall" {
			return domain.Task{}, errors.New("APPLICATION_SERVICE_SLOT_INVALID")
		}
	}
	var task domain.Task
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		app := findObject(state.Applications, applicationID)
		if app == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		if operation == "restart" && (len(objectStringSlice(app["discoveryMissingBindings"])) > 0 || len(objectStringSlice(app["discoveryMissingNodes"])) > 0) {
			return errors.New("DEPLOYMENT_BINDINGS_REQUIRED")
		}
		config := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", applicationID)
		config = activeGenerationConfig(app, config)
		if serviceSlotKey != "" {
			matched := false
			for _, service := range objectSlice(config["services"]) {
				matched = matched || stringValue(service["slotKey"]) == serviceSlotKey
			}
			if !matched {
				return errors.New("APPLICATION_SERVICE_SLOT_INVALID")
			}
		}
		if err := deploymentPluginGuard(*state, config); err != nil {
			return err
		}
		if err := applicationOperationGenerationGuard(app); err != nil {
			return err
		}
		payload := map[string]any{
			"applicationId": applicationID, "removeVolumes": removeVolumes,
			"projectId":             app["projectId"],
			"runtimeConfigSnapshot": domain.CloneObjectWithoutUserReferences(config),
			"runtimeTargetRevision": applicationOperationTargetRevision(app, config),
		}
		if serviceSlotKey != "" {
			payload["serviceSlotKey"] = serviceSlotKey
		}
		if (operation == "start" || operation == "restart") && serviceSlotKey == "" {
			snapshot, err := applicationStageInputSnapshot(*state, applicationID, config, "runtime")
			if err != nil {
				return err
			}
			payload["applicationInputs"] = snapshot
			payload["previousInputKeys"] = app["appliedRuntimeKeys"]
		}
		task = newTask(operation+"_application", "application", applicationID, stringValue(app["name"]), payload)
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) applicationServiceInput(ctx context.Context, applicationID string, configSnapshot domain.Object) (ApplicationServiceInput, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return ApplicationServiceInput{}, err
	}
	app := findObject(state.Applications, applicationID)
	if app == nil {
		return ApplicationServiceInput{}, errors.New("APPLICATION_NOT_FOUND")
	}
	config := configSnapshot
	if config == nil {
		config = activeGenerationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", applicationID))
	}
	serverID := stringValue(config["deploymentManagerServerId"])
	location := deployedLocation(app)
	if serverID == "" && location != nil {
		return ApplicationServiceInput{}, errors.New("APPLICATION_RUNTIME_CHECK_REQUIRED")
	}
	if serverID == "" {
		if configuredRuntimeKind(config) == runtimeKindDocker || (len(objectSlice(config["services"])) > 0 && len(serviceServerIDs(config)) == 0) {
			return ApplicationServiceInput{}, errors.New("APPLICATION_DEPLOYMENT_NODE_REQUIRED")
		}
		return ApplicationServiceInput{}, errors.New("APPLICATION_DEPLOYMENT_MANAGER_REQUIRED")
	}
	if err := validateRuntimeKind(config); err != nil {
		return ApplicationServiceInput{}, err
	}
	server := findObject(state.Servers, serverID)
	if server == nil {
		return ApplicationServiceInput{}, errors.New("SERVER_NOT_FOUND")
	}
	if !serverAvailableToProject(server, stringValue(app["projectId"])) {
		return ApplicationServiceInput{}, errors.New("APPLICATION_DEPLOYMENT_MANAGER_PROJECT_MISMATCH")
	}
	cluster := firstNonEmptyString(stringValue(location["deploymentClusterId"]), stringValue(config["deploymentClusterId"]), deploymentIdentity(state, config))
	if err := validateDeploymentLocation(app, config, cluster); err != nil {
		return ApplicationServiceInput{}, err
	}
	key, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return ApplicationServiceInput{}, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	observed := config
	if configSnapshot == nil {
		current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
		plan := findObject(state.ReleasePlans, stringValue(current["id"]))
		// 草稿的探测路径、端口和网络在发布成功前不参与线上判断。
		if build := objectMapFromAny(plan["buildSnapshot"]); plan["applicationId"] == applicationID && configuredRuntimeKind(build) == configuredRuntimeKind(config) {
			observed = build
		}
	}
	input := ApplicationServiceInput{
		RuntimeKind:   configuredRuntimeKind(config),
		ApplicationID: applicationID, Server: cloneObject(server), SSHKey: key,
		Outputs:   objectSlice(config["outputVariables"]),
		ClusterID: cluster, Readiness: cloneObject(objectMapFromAny(observed["readiness"])),
		Ports:    configuredServicePorts(objectMapFromAny(observed["containerConfig"])),
		Services: []ApplicationServiceTarget{}, Servers: state.Servers,
	}
	if input.RuntimeKind == runtimeKindDocker {
		input.InactiveDockerContainers = inactiveDockerContainers(app)
		input.Network = dockerApplicationNetworkName(applicationID)
	} else {
		input.Network = firstNonEmptyString(stringValue(objectMapFromAny(observed["swarmRuntime"])["overlayNetwork"]), "iquops-public")
	}
	for _, service := range objectSlice(deploymentRuntime(config)["services"]) {
		input.Services = append(input.Services, ApplicationServiceTarget{
			ServiceSlotKey: stringValue(service["slotKey"]), ServiceName: stringValue(service["serviceName"]),
			ServerID: stringValue(service["serverId"]), Replicas: int(numberValue(service["replicas"])),
		})
	}
	return input, nil
}

func applicationUnavailableReason(err error) string {
	if err == nil {
		return ""
	}
	code, _, _ := strings.Cut(err.Error(), ":")
	if domain.IsPublicDiagnosticCode(code) && (strings.HasPrefix(code, "APPLICATION_") || strings.HasPrefix(code, "SWARM_") || strings.HasPrefix(code, "SERVER_") || strings.HasPrefix(code, "SSH_")) {
		return code
	}
	return "APPLICATION_REMOTE_QUERY_FAILED"
}
