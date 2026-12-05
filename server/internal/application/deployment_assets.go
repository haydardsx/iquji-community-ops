package application

import (
	"context"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// applicationAssetView 只公开资产资料及部署摘要，运行配置仍由部署独立维护。
func applicationAssetView(state domain.State, asset domain.Object) domain.Object {
	result := cloneObject(asset)
	deployments := []domain.Object{}
	for _, item := range state.Applications {
		if item["parentApplicationId"] == asset["id"] {
			deployments = append(deployments, deploymentView(state, item))
		}
	}
	result["deployments"] = deployments
	result["deploymentCount"] = len(deployments)
	return result
}

func deploymentView(state domain.State, deployment domain.Object) domain.Object {
	asset := findObject(state.ApplicationAssets, stringValue(deployment["parentApplicationId"]))
	return domain.Object{
		"id": deployment["id"], "deploymentId": deployment["id"],
		"applicationId": deployment["parentApplicationId"], "projectId": deployment["projectId"],
		"applicationName": asset["name"], "name": deployment["deploymentName"],
		"status": deployment["status"], "sourceKind": deployment["sourceKind"],
		"createdAt": deployment["createdAt"], "updatedAt": deployment["updatedAt"],
	}
}

func (r *Runtime) ApplicationAsset(ctx context.Context, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	asset := findObject(state.ApplicationAssets, id)
	if asset == nil {
		return nil, errors.New("APPLICATION_NOT_FOUND")
	}
	return applicationAssetView(state, asset), nil
}

func (r *Runtime) SaveApplicationAsset(ctx context.Context, id string, input domain.Object) (domain.Object, error) {
	if !objectOnlyContainsKeys(input, "name", "description", "projectId", "tags") {
		return nil, errors.New("APPLICATION_ASSET_INPUT_INVALID")
	}
	var result domain.Object
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if id != "" && applicationOperationActive(*state, id) != nil {
			return errors.New("APPLICATION_OPERATION_ACTIVE")
		}
		if findObject(state.Projects, stringValue(input["projectId"])) == nil && input["projectId"] != nil {
			return errors.New("PROJECT_NOT_FOUND")
		}
		asset := findObject(state.ApplicationAssets, id)
		if id == "" {
			if findObject(state.Projects, stringValue(input["projectId"])) == nil {
				return errors.New("PROJECT_NOT_FOUND")
			}
			asset = domain.Object{"id": domain.NewID("app"), "createdAt": domain.Now(), "description": ""}
			state.ApplicationAssets = append(state.ApplicationAssets, asset)
		} else if asset == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		if value, ok := input["name"]; ok {
			name := strings.TrimSpace(stringValue(value))
			if name == "" || len(name) > 240 {
				return errors.New("APPLICATION_NAME_INVALID")
			}
			asset["name"] = name
		}
		if stringValue(asset["name"]) == "" {
			return errors.New("APPLICATION_NAME_INVALID")
		}
		for _, key := range []string{"description", "projectId", "tags"} {
			if value, ok := input[key]; ok {
				asset[key] = value
			}
		}
		asset["updatedAt"] = domain.Now()
		for _, deployment := range state.Applications {
			if deployment["parentApplicationId"] == asset["id"] {
				if deployment["projectId"] != asset["projectId"] {
					return errors.New("APPLICATION_PROJECT_CHANGE_REQUIRES_NO_DEPLOYMENTS")
				}
				deployment["name"] = asset["name"]
			}
		}
		result = applicationAssetView(*state, asset)
		return nil
	})
	return result, err
}

func (r *Runtime) DeleteApplicationAsset(ctx context.Context, id string) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		if applicationOperationActive(*state, id) != nil {
			return errors.New("APPLICATION_OPERATION_ACTIVE")
		}
		if findObject(state.ApplicationAssets, id) == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		for _, deployment := range state.Applications {
			if deployment["parentApplicationId"] == id {
				return errors.New("APPLICATION_HAS_DEPLOYMENTS")
			}
		}
		state.ApplicationAssets = domain.DeleteObjectByID(state.ApplicationAssets, id)
		return nil
	})
}

// ResolveDeployment 固定一次明确选择，绝不把多部署资产默认为第一个环境。
func (r *Runtime) ResolveDeployment(ctx context.Context, applicationID, selected string) (string, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	if findObject(state.ApplicationAssets, applicationID) == nil {
		if deployment := findObject(state.Applications, applicationID); deployment != nil && (selected == "" || selected == applicationID) {
			return applicationID, nil
		}
		return "", errors.New("APPLICATION_NOT_FOUND")
	}
	matches := []string{}
	for _, deployment := range state.Applications {
		if deployment["parentApplicationId"] == applicationID {
			matches = append(matches, stringValue(deployment["id"]))
		}
	}
	if selected != "" {
		if containsString(matches, selected) {
			return selected, nil
		}
		return "", errors.New("DEPLOYMENT_NOT_FOUND")
	}
	if len(matches) == 0 {
		return "", errors.New("DEPLOYMENT_NOT_FOUND")
	}
	if len(matches) != 1 {
		return "", errors.New("DEPLOYMENT_SELECTION_REQUIRED")
	}
	return matches[0], nil
}

func (r *Runtime) Deployments(ctx context.Context, applicationID, projectID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	items := []domain.Object{}
	for _, item := range state.Applications {
		if applicationID != "" && item["parentApplicationId"] != applicationID || projectID != "" && item["projectId"] != projectID {
			continue
		}
		items = append(items, deploymentView(state, item))
	}
	return domain.Object{"items": items}, nil
}

func (r *Runtime) Deployment(ctx context.Context, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	item := findObject(state.Applications, id)
	if item == nil {
		return nil, errors.New("DEPLOYMENT_NOT_FOUND")
	}
	return deploymentView(state, item), nil
}

func (r *Runtime) CreateDeployment(ctx context.Context, applicationID string, input domain.Object) (domain.Object, error) {
	if !objectOnlyContainsKeys(input, "name", "applicationId", "templateId", "config") {
		return nil, errors.New("DEPLOYMENT_INPUT_INVALID")
	}
	name := strings.TrimSpace(stringValue(input["name"]))
	if name == "" || len(name) > 120 {
		return nil, errors.New("DEPLOYMENT_NAME_INVALID")
	}
	var result domain.Object
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if applicationOperationActive(*state, applicationID) != nil {
			return errors.New("APPLICATION_OPERATION_ACTIVE")
		}
		asset := findObject(state.ApplicationAssets, applicationID)
		if asset == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		for _, existing := range state.Applications {
			if existing["parentApplicationId"] == applicationID && existing["deploymentName"] == name {
				return errors.New("DEPLOYMENT_NAME_CONFLICT")
			}
		}
		now := domain.Now()
		deployment := normalizeCreatedObject("applications", domain.Object{"id": domain.NewID("dep"), "parentApplicationId": applicationID, "name": asset["name"], "deploymentName": name, "projectId": asset["projectId"], "createdAt": now, "updatedAt": now}, state)
		deployment["deploymentId"] = deployment["id"]
		if templateID := stringValue(input["templateId"]); templateID != "" {
			if err := instantiateApplicationTemplate(state, deployment, templateID); err != nil {
				return err
			}
		} else if cfg := objectMapFromAny(input["config"]); len(cfg) > 0 {
			if err := createTemplateDraft(state, deployment, cfg); err != nil {
				return err
			}
		}
		state.Applications = append(state.Applications, deployment)
		result = deploymentView(*state, deployment)
		return nil
	})
	return result, err
}

func (r *Runtime) RenameDeployment(ctx context.Context, id string, input domain.Object) (domain.Object, error) {
	if !objectOnlyContainsKeys(input, "name") {
		return nil, errors.New("DEPLOYMENT_INPUT_INVALID")
	}
	name := strings.TrimSpace(stringValue(input["name"]))
	if name == "" || len(name) > 120 {
		return nil, errors.New("DEPLOYMENT_NAME_INVALID")
	}
	var result domain.Object
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if applicationOperationActive(*state, id) != nil {
			return errors.New("APPLICATION_OPERATION_ACTIVE")
		}
		item := findObject(state.Applications, id)
		if item == nil {
			return errors.New("DEPLOYMENT_NOT_FOUND")
		}
		for _, existing := range state.Applications {
			if existing["id"] != id && existing["parentApplicationId"] == item["parentApplicationId"] && existing["deploymentName"] == name {
				return errors.New("DEPLOYMENT_NAME_CONFLICT")
			}
		}
		item["deploymentName"], item["updatedAt"] = name, domain.Now()
		result = deploymentView(*state, item)
		return nil
	})
	return result, err
}

func (r *Runtime) DeploymentWorkspace(ctx context.Context, id string) (map[string]any, error) {
	deployment, err := r.Deployment(ctx, id)
	if err != nil {
		return nil, err
	}
	workspace, err := r.Workspace(ctx, stringValue(deployment["projectId"]), id)
	if err == nil {
		workspace["deployment"] = deployment
	}
	return workspace, err
}
