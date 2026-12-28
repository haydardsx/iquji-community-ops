package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func deployedLocation(app domain.Object) domain.Object {
	if location := objectMapFromAny(app["deploymentLocation"]); len(location) > 0 {
		return location
	}
	return nil
}

// 发布与远端操作以已核验的部署位置为准。
func validateDeploymentLocation(app, config domain.Object, cluster string) error {
	manager := stringValue(config["deploymentManagerServerId"])
	if expected := stringValue(config["deploymentClusterId"]); expected != "" && expected != cluster {
		return errors.New("APPLICATION_SWARM_CLUSTER_MISMATCH")
	}
	location := deployedLocation(app)
	if location == nil {
		return nil
	}
	if original := stringValue(location["deploymentManagerServerId"]); original != "" && manager != original {
		return errors.New("APPLICATION_DEPLOYMENT_LOCATION_CHANGED")
	}
	fixed := stringValue(location["deploymentClusterId"])
	if fixed != "" && fixed != cluster {
		return errors.New("APPLICATION_SWARM_CLUSTER_MISMATCH")
	}
	if manager == "" || fixed == "" || stringValue(location["deploymentManagerServerId"]) == "" {
		return errors.New("APPLICATION_RUNTIME_CHECK_REQUIRED")
	}
	return nil
}

func pinReleaseLocation(state *domain.State, plan domain.Object) error {
	id := stringValue(plan["applicationId"])
	app := findObject(state.Applications, id)
	if app == nil {
		return errors.New("APPLICATION_NOT_FOUND")
	}
	cluster := stringValue(plan["deploymentClusterId"])
	cfg := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", id)
	if cfg == nil || cfg["deploymentManagerServerId"] != plan["deploymentManagerServerId"] {
		return errors.New("APPLICATION_DEPLOYMENT_LOCATION_CHANGED")
	}
	if cluster == "" {
		return errors.New("APPLICATION_RUNTIME_CHECK_REQUIRED")
	}
	if err := validateDeploymentLocation(app, cfg, cluster); err != nil {
		return err
	}
	app["deploymentLocation"] = domain.Object{"runtimeKind": plan["runtimeKind"], "deploymentManagerServerId": plan["deploymentManagerServerId"], "deploymentClusterId": cluster}
	return nil
}
