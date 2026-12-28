package application

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (e *SystemApplicationRuntimeExecutor) applyDockerApplicationServices(ctx context.Context, input ApplicationServiceInput, operation string) (ApplicationRuntimeSnapshot, error) {
	if operation != "start" && operation != "stop" && operation != "restart" && operation != "uninstall" {
		return ApplicationRuntimeSnapshot{}, errors.New("APPLICATION_ACTION_UNSUPPORTED")
	}
	ctx, cancel := context.WithTimeout(ctx, 120*time.Second)
	defer cancel()
	remote, err := e.dial(ctx, input)
	if err != nil {
		return ApplicationRuntimeSnapshot{}, err
	}
	defer remote.Close()
	before, err := inspectDockerApplicationContainers(ctx, remote, input)
	if err != nil {
		return before, err
	}
	if len(before.Services) == 0 {
		if operation == "uninstall" {
			return before, nil
		}
		return before, errors.New("APPLICATION_NOT_DEPLOYED")
	}
	targets, err := applicationServiceOperationTargets(before, input, operation)
	if err != nil {
		return before, err
	}
	for _, service := range before.Services {
		if values, exists := input.Environment[service.ServiceSlotKey]; exists && (operation == "start" || operation == "restart") {
			if !dockerServiceEnvironmentMatches(service.Environment, values, input.PreviousInputKeys) {
				return before, errors.New("APPLICATION_RUNTIME_ENVIRONMENT_REDEPLOY_REQUIRED")
			}
		}
		command, err := dockerApplicationActionCommand(input.ApplicationID, service, operation, targets[service.ServiceID])
		if err != nil {
			return before, err
		}
		if command == "" {
			continue
		}
		if _, _, err := remote.Run(ctx, command, 65536); err != nil {
			current, queryErr := inspectDockerApplicationContainers(ctx, remote, input)
			if queryErr == nil {
				return current, errors.New("APPLICATION_RUNTIME_ACTION_PARTIALLY_FAILED")
			}
			return before, errors.New("APPLICATION_RUNTIME_ACTION_FAILED")
		}
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	latest := before
	for {
		current, err := inspectDockerApplicationContainers(ctx, remote, input)
		if err != nil {
			return latest, err
		}
		latest = current
		if dockerApplicationOperationConverged(before, current, operation, targets) {
			return current, nil
		}
		select {
		case <-ctx.Done():
			return latest, errors.New("APPLICATION_RUNTIME_CONVERGENCE_TIMEOUT")
		case <-ticker.C:
		}
	}
}

func dockerServiceEnvironmentMatches(current []string, values map[string]string, managed []string) bool {
	expected := map[string]string{}
	for _, pair := range current {
		key, value, found := strings.Cut(pair, "=")
		if found && !containsString(managed, key) {
			expected[key] = value
		}
	}
	for key, value := range values {
		expected[key] = value
	}
	actual := map[string]string{}
	for _, pair := range current {
		key, value, found := strings.Cut(pair, "=")
		if found {
			actual[key] = value
		}
	}
	if len(actual) != len(expected) {
		return false
	}
	for key, value := range expected {
		if actual[key] != value {
			return false
		}
	}
	return true
}

func dockerApplicationActionCommand(applicationID string, service ApplicationServiceState, operation string, target int) (string, error) {
	if !applicationResourceName.MatchString(service.ServiceID) || !applicationResourceName.MatchString(applicationID) {
		return "", errors.New("APPLICATION_CONTAINER_ID_INVALID")
	}
	id := shellQuote(service.ServiceID)
	guard := "test \"$(docker inspect " + id + " --format '{{index .Config.Labels \"iquops.owner\"}}|{{index .Config.Labels \"iquops.application-id\"}}|{{index .Config.Labels \"iquops.runtime-kind\"}}')\" = " + shellQuote("iquops|"+applicationID+"|docker") + " && "
	switch operation {
	case "start":
		if service.DesiredReplicas == 1 {
			return "", nil
		}
		return guard + "docker start " + id, nil
	case "stop":
		if service.DesiredReplicas == 0 {
			return "", nil
		}
		return guard + "docker stop --time 10 " + id, nil
	case "restart":
		if service.DesiredReplicas == 0 {
			return "", nil
		}
		return guard + "docker restart --time 10 " + id, nil
	case "uninstall":
		if service.DesiredReplicas > 0 {
			return guard + "docker rm --force " + id, nil
		}
		return guard + "docker rm " + id, nil
	default:
		return "", errors.New("APPLICATION_ACTION_UNSUPPORTED")
	}
}

func dockerApplicationOperationConverged(before, after ApplicationRuntimeSnapshot, operation string, targets map[string]int) bool {
	if operation == "uninstall" {
		return len(after.Services) == 0
	}
	if len(before.Services) != len(after.Services) {
		return false
	}
	for _, service := range after.Services {
		target, exists := targets[service.ServiceID]
		if !exists || service.DesiredReplicas != target || service.RunningReplicas != target {
			return false
		}
		if service.HealthStatus == "unhealthy" || service.HealthStatus == "starting" {
			return false
		}
		if operation == "restart" && target > 0 {
			for _, previous := range before.Services {
				if previous.ServiceID == service.ServiceID && previous.StartedAt == service.StartedAt {
					return false
				}
			}
		}
	}
	return true
}

func dockerPublishedPort(bindings domain.Object, target int, protocol string) int {
	transport := protocol
	if transport == "http" {
		transport = "tcp"
	}
	for _, binding := range objectSlice(bindings[strconv.Itoa(target)+"/"+transport]) {
		if port, err := strconv.Atoi(stringValue(binding["HostPort"])); err == nil {
			return port
		}
	}
	return 0
}
