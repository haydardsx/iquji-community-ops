package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) UpsertApplicationConfig(ctx context.Context, applicationID string, input domain.Object) (domain.Object, error) {
	return r.upsertApplicationConfig(ctx, applicationID, input, nil)
}

func (r *Runtime) upsertApplicationConfig(ctx context.Context, applicationID string, input domain.Object, ports *PublishedPortsPatch) (domain.Object, error) {
	if input == nil {
		input = domain.Object{}
	}
	if err := validateManagedDeploymentConfigInput(input); err != nil {
		return nil, err
	}
	checkedManager, err := r.checkedApplicationManager(ctx, applicationID, input)
	if err != nil {
		return nil, err
	}
	var result domain.Object
	err = r.Store.MutateState(ctx, func(state *domain.State) error {
		application := findObject(state.Applications, applicationID)
		if application == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		if applicationOperationActive(*state, applicationID) != nil {
			return errors.New("APPLICATION_OPERATION_ACTIVE")
		}
		existing := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", applicationID)
		if _, provided := input["deploymentManagerServerId"]; provided && checkedManager != stringValue(existing["deploymentManagerServerId"]) {
			return errors.New("APPLICATION_DEPLOYMENT_LOCATION_CHANGED")
		}
		result = cloneObject(existing)
		if result == nil {
			result = domain.Object{"services": []domain.Object{}, "containerConfig": defaultContainerConfig()}
		}
		for key, value := range domain.CloneObjectWithoutUserReferences(input) {
			if key != "id" && key != "createdAt" && key != "updatedAt" && key != "applicationId" {
				result[key] = value
			}
		}
		if ports != nil {
			if err := applyPublishedPortPatch(existing, result, *ports); err != nil {
				return err
			}
		} else if err := preservePublishedPorts(existing, result, input); err != nil {
			return err
		}
		reconcileDeploymentSelection(existing, result, input)
		if raw, supplied := input["sourceConfig"]; supplied {
			kind := stringValue(result["sourceKind"])
			if kind != "" && sourceKindForProvider(stringValue(objectMapFromAny(raw)["provider"])) != kind {
				return errors.New("APPLICATION_SOURCE_KIND_INVALID")
			}
		}
		if kind := stringValue(input["sourceKind"]); kind != "" {
			if source := objectMapFromAny(result["sourceConfig"]); len(source) > 0 && sourceKindForProvider(stringValue(source["provider"])) != kind {
				delete(result, "sourceConfig")
				delete(result, "buildServerId")
				delete(result, "deliveryConfig")
				delete(result, "buildConfig")
			}
			application["sourceKind"] = kind
		}
		if err := normalizeApplicationConfiguration(*state, application, result, false); err != nil {
			return err
		}
		managerChanged := stringValue(existing["deploymentManagerServerId"]) != stringValue(result["deploymentManagerServerId"])
		runtimeKindChanged := configuredRuntimeKind(existing) != configuredRuntimeKind(result)
		if (managerChanged || runtimeKindChanged) && deployedLocation(application) != nil {
			return errors.New("APPLICATION_RUNTIME_UNINSTALL_REQUIRED")
		}
		if err := validateDeploymentSelection(*state, application, result, input); err != nil {
			return err
		}
		discoveryBindingsAfterSave(application, result, input)
		updateApplicationSourceKind(application, result)
		now := domain.Now()
		if stringValue(result["id"]) == "" {
			result["id"] = domain.NewID("depconf")
			result["createdAt"] = now
		}
		result["applicationId"], result["updatedAt"] = applicationID, now
		if existing == nil {
			state.ApplicationDeploymentConfigs = append(state.ApplicationDeploymentConfigs, result)
		} else {
			for index, item := range state.ApplicationDeploymentConfigs {
				if stringValue(item["applicationId"]) == applicationID {
					state.ApplicationDeploymentConfigs[index] = result
					break
				}
			}
		}
		state.OperationLogs = append(state.OperationLogs, newOperationLog("update_application_deployment_config", "application", applicationID, "succeeded", "应用配置已保存", ""))
		return nil
	})
	return result, err
}

func updateApplicationSourceKind(application, config domain.Object) {
	if provider := stringValue(objectMapFromAny(config["sourceConfig"])["provider"]); provider != "" {
		config["sourceKind"] = sourceKindForProvider(provider)
		application["sourceKind"] = provider
		if provider == "git" {
			application["deploymentEngine"] = "jenkins-" + configuredRuntimeKind(config)
		} else {
			application["deploymentEngine"] = configuredRuntimeKind(config)
			delete(config, "buildServerId")
			delete(config, "deliveryConfig")
			delete(config, "buildConfig")
		}
	}
}

func validateManagedDeploymentConfigInput(input domain.Object) error {
	if !objectOnlyContainsKeys(input, "id", "applicationId", "createdAt", "updatedAt", "sourceConfig", "sourceKind", "runtimeKind", "buildServerId", "deploymentManagerServerId", "services", "containerConfig", "environmentVariables", "outputVariables", "deliveryConfig", "swarmRuntime", "releaseStrategy", "readiness", "coexistenceConfirmed", "buildConfig", "imageRetentionPolicy") {
		return errors.New("APPLICATION_DEPLOYMENT_CONFIG_INVALID")
	}
	if sourceKind, supplied := input["sourceKind"]; supplied && sourceKind != "git" && sourceKind != "image" && sourceKind != "package" {
		return errors.New("APPLICATION_SOURCE_KIND_INVALID")
	}
	if raw, exists := input["sourceConfig"]; exists {
		if _, err := validateApplicationSourceConfig(objectMapFromAny(raw)); err != nil {
			return err
		}
	}
	if raw, exists := input["buildConfig"]; exists {
		build := objectMapFromAny(raw)
		if !objectOnlyContainsKeys(build, "environment", "buildStrategy", "buildType", "toolchainRequirements", "dockerfileConfig", "buildImagePolicy") {
			return errors.New("MANAGED_JENKINS_BUILD_CONFIG_INVALID")
		}
		if len(objectSlice(build["toolchainRequirements"])) > 0 {
			return errors.New("MANAGED_JENKINS_CUSTOM_COMMAND_FORBIDDEN")
		}
		if dockerfile := objectMapFromAny(build["dockerfileConfig"]); len(dockerfile) > 0 && !objectOnlyContainsKeys(dockerfile, "buildContextPath", "dockerfilePath", "buildArgsTemplate") {
			return errors.New("MANAGED_JENKINS_BUILD_CONFIG_INVALID")
		}
		if policy := objectMapFromAny(build["buildImagePolicy"]); len(policy) > 0 && !objectOnlyContainsKeys(policy, "cacheEnabled") {
			return errors.New("MANAGED_JENKINS_BUILD_CONFIG_INVALID")
		}
	}
	raw, exists := input["deliveryConfig"]
	if !exists {
		return nil
	}
	delivery := objectMapFromAny(raw)
	if len(delivery) == 0 {
		return errors.New("MANAGED_JENKINS_PIPELINE_INVALID")
	}
	if _, exists := delivery["buildServerId"]; exists {
		return errors.New("BUILD_SERVER_NESTED_FORBIDDEN")
	}
	if executor := stringValue(delivery["executor"]); executor != "" && executor != "jenkins" {
		return errors.New("MANAGED_JENKINS_PIPELINE_INVALID")
	}
	if !objectOnlyContainsKeys(delivery, "executor", "pipeline", "registrySync") {
		return errors.New("MANAGED_JENKINS_PIPELINE_INVALID")
	}
	pipeline := objectMapFromAny(delivery["pipeline"])
	if _, supplied := delivery["pipeline"]; supplied && (len(pipeline) == 0 || !objectOnlyContainsKeys(pipeline, "folder", "jobName", "jobTemplate", "triggerMode")) {
		return errors.New("MANAGED_JENKINS_PIPELINE_INVALID")
	}
	for key, expected := range map[string]string{
		"folder":      domain.ManagedJenkinsFolder,
		"jobName":     domain.ManagedJenkinsJob,
		"jobTemplate": domain.ManagedJenkinsJobTemplate,
		"triggerMode": "ops_manual",
	} {
		if value := stringValue(pipeline[key]); value != "" && value != expected {
			return errors.New("MANAGED_JENKINS_PIPELINE_INVALID")
		}
	}
	if rawSync, exists := delivery["registrySync"]; exists {
		return validateRegistrySync(objectMapFromAny(rawSync))
	}
	return nil
}

func objectOnlyContainsKeys(input domain.Object, allowed ...string) bool {
	allowedKeys := map[string]bool{}
	for _, key := range allowed {
		allowedKeys[key] = true
	}
	for key := range input {
		if !allowedKeys[key] {
			return false
		}
	}
	return true
}

func normalizeManagedDeliveryConfig(config domain.Object) {
	delivery := objectMapFromAny(config["deliveryConfig"])
	if len(delivery) == 0 {
		return
	}
	delete(delivery, "buildServerId")
	pipeline := objectMapFromAny(delivery["pipeline"])
	if len(pipeline) == 0 {
		pipeline = domain.Object{}
	}
	pipeline["folder"] = domain.ManagedJenkinsFolder
	pipeline["jobName"] = domain.ManagedJenkinsJob
	pipeline["jobTemplate"] = domain.ManagedJenkinsJobTemplate
	pipeline["triggerMode"] = "ops_manual"
	delivery["pipeline"] = pipeline
	config["deliveryConfig"] = delivery
}

func serverAvailableToProject(server domain.Object, projectID string) bool {
	projectIDs := objectStringSlice(server["projectIds"])
	return len(projectIDs) == 0 || containsString(projectIDs, projectID)
}
