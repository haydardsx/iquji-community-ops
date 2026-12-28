package application

import (
	"encoding/json"
	"errors"
	"math"
	"regexp"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

var applicationResourceName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`)

// 接管中未知的来源统一省略；非空或错误类型仍交给正式来源校验拒绝。
func normalizeMissingApplicationSource(config domain.Object) bool {
	switch source := config["sourceConfig"].(type) {
	case nil:
	case domain.Object:
		if len(source) != 0 {
			return false
		}
	case map[string]any:
		if len(source) != 0 {
			return false
		}
	default:
		return false
	}
	delete(config, "sourceConfig")
	return true
}

func normalizeApplicationConfiguration(state domain.State, application, config domain.Object, allowUnboundCredentials bool) error {
	if err := validateRuntimeKind(config); err != nil {
		return err
	}
	if raw, exists := config["sourceConfig"]; exists {
		source, err := validateApplicationSourceConfig(objectMapFromAny(raw))
		if err != nil {
			return err
		}
		if ref := stringValue(source["authSecretRef"]); ref != "" {
			if credentialForPurpose(state, ref, "git_token") == nil {
				return errors.New("APPLICATION_GIT_SECRET_INVALID")
			}
		}
		config["sourceConfig"] = source
	}
	projectID := stringValue(application["projectId"])
	for _, field := range []string{"buildServerId", "deploymentManagerServerId"} {
		id := stringValue(config[field])
		if id == "" {
			if field == "deploymentManagerServerId" {
				config[field] = ""
			} else {
				delete(config, field)
			}
			continue
		}
		server := findObject(state.Servers, id)
		if server == nil {
			if field == "buildServerId" {
				return errors.New("BUILD_SERVER_NOT_FOUND")
			}
			return errors.New("DEPLOYMENT_MANAGER_NOT_FOUND")
		}
		if !serverAvailableToProject(server, projectID) {
			if field == "buildServerId" {
				return errors.New("BUILD_SERVER_NOT_AVAILABLE_TO_PROJECT")
			}
			return errors.New("DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT")
		}
	}
	if err := normalizeDeploymentRuntimeConfig(state, projectID, config); err != nil {
		return err
	}
	if err := validateVolumeClaims(state, stringValue(application["id"]), objectMapFromAny(config["containerConfig"])); err != nil {
		return err
	}
	if variables, exists := config["environmentVariables"]; exists {
		if !applicationObjectArray(variables) {
			return errors.New("APPLICATION_VARIABLE_INVALID")
		}
		normalized, err := normalizeApplicationVariables(state, objectSlice(variables), objectSlice(config["services"]), stringValue(application["id"]), allowUnboundCredentials)
		if err != nil {
			return err
		}
		config["environmentVariables"] = normalized
	}
	if err := validateApplicationOutputs(state, application, config); err != nil {
		return err
	}
	if err := validateRegistryCredential(state, registrySyncConfig(config)); err != nil {
		return err
	}
	normalizeManagedDeliveryConfig(config)
	return nil
}

func applicationObjectArray(value any) bool {
	switch items := value.(type) {
	case []domain.Object:
		return true
	case []any:
		for _, item := range items {
			switch item.(type) {
			case domain.Object, map[string]any:
			default:
				return false
			}
		}
		return true
	default:
		return false
	}
}

func integerInRange(value any, minimum, maximum float64) bool {
	var number float64
	switch typed := value.(type) {
	case int:
		number = float64(typed)
	case int64:
		number = float64(typed)
	case float64:
		number = typed
	case json.Number:
		parsed, err := typed.Float64()
		if err != nil {
			return false
		}
		number = parsed
	default:
		return false
	}
	return number >= minimum && number <= maximum && number == math.Trunc(number)
}
