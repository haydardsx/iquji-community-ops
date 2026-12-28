package application

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

var discoveryID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,159}$`)

func (r *Runtime) DeploymentDiscovery(ctx context.Context, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	srv := findObject(state.Servers, id)
	if srv == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	report := findObject(state.DeploymentDiscoveries, id)
	instance, err := inventoryInstance(state, id, false)
	if err != nil {
		return nil, err
	}
	if report == nil || report["connection"] != inventoryConnection(srv) || report["status"] == "complete" && report["instance"] != instance {
		return domain.Object{"serverId": id, "status": "unscanned", "applications": []domain.Object{}}, nil
	}
	return report, nil
}

func (r *Runtime) RefreshDeploymentDiscovery(ctx context.Context, id string) (domain.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, 50*time.Second)
	defer cancel()
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	srv := findObject(state.Servers, id)
	if srv == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	fingerprint := stringValue(srv["sshHostFingerprint"])
	if fingerprint == "" {
		return nil, errors.New("SSH_HOST_KEY_TRUST_REQUIRED")
	}
	instance, err := inventoryInstance(state, id, false)
	if err != nil {
		return nil, err
	}
	started := domain.Now()
	key, ok := r.serverSSHSecretMaterial(ctx, state, srv)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, readErr := r.openTerminalSSH(ctx, srv, key)
	var remote domain.Object
	if readErr == nil {
		defer client.Close()
		remote, readErr = readDeploymentInventory(ctx, client)
	}
	var result domain.Object
	err = r.Store.MutateState(ctx, func(s *domain.State) error {
		current := findObject(s.Servers, id)
		if current == nil || inventoryConnection(current) != inventoryConnection(srv) {
			return errors.New("SERVER_CONNECTION_CHANGED")
		}
		active, e := inventoryInstance(*s, id, false)
		if e != nil {
			return e
		}
		if instance != active {
			return errors.New("PLUGIN_INSTANCE_CHANGED")
		}
		prior := findObject(s.DeploymentDiscoveries, id)
		if prior != nil && observedAfter(stringValue(prior["startedAt"]), started) {
			result = prior
			return nil
		}
		if readErr != nil {
			result = domain.Object{"applications": []domain.Object{}, "connection": inventoryConnection(current)}
			result["status"] = "unavailable"
			result["errorCode"] = stableErrorCode(readErr, "DEPLOYMENT_DISCOVERY_FAILED")
		} else {
			result = cloneObject(remote)
			if result == nil {
				return errors.New("DEPLOYMENT_DISCOVERY_FAILED")
			}
			previewDeploymentInventory(*s, current, result)
		}
		result["id"], result["serverId"], result["fingerprint"], result["checkedAt"], result["startedAt"] = id, id, fingerprint, domain.Now(), started
		if prior == nil {
			s.DeploymentDiscoveries = append(s.DeploymentDiscoveries, result)
		} else {
			for i, item := range s.DeploymentDiscoveries {
				if item["id"] == id {
					s.DeploymentDiscoveries[i] = result
					break
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, readErr
}

type AdoptDeploymentInput struct {
	ExpectedAssetID string `json:"-"`
	PreviewID       string `json:"previewId"`
	ApplicationID   string `json:"applicationId"`
	ProjectID       string `json:"projectId"`
	ProjectName     string `json:"projectName"`
	ApplicationName string `json:"applicationName"`
	Revision        string `json:"revision"`
}

// 直接操作在弹出确认窗口前核对实际应用资产。重试只能沿用原任务中的归属。
func (r *Runtime) DeploymentAdoptionAsset(ctx context.Context, id string, input AdoptDeploymentInput) (string, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	task, err := prepareDeploymentAdoption(ctx, state, id, input)
	if err != nil {
		return "", err
	}
	owner := stringValue(task.Payload["parentApplicationId"])
	if owner == "" {
		return "", errors.New("DEPLOYMENT_ADOPTION_UNAVAILABLE")
	}
	return owner, nil
}

func prepareDeploymentAdoption(ctx context.Context, state domain.State, id string, input AdoptDeploymentInput) (domain.Task, error) {
	if !discoveryID.MatchString(input.ApplicationID) || !discoveryID.MatchString(input.ProjectID) || !validDiscoveryName(input.ProjectName) || !validDiscoveryName(input.ApplicationName) || !discoveryID.MatchString(input.Revision) {
		return domain.Task{}, errors.New("DEPLOYMENT_ADOPTION_INVALID")
	}
	p := pluginObject(input)
	task := newTask("adopt_server_deployment", "server", id, "", p)
	if reused, err := reuseTaskRequest(ctx, state, &task); reused || err != nil {
		return task, err
	}
	item, err := validateAdoption(state, id, p)
	if err != nil {
		return domain.Task{}, err
	}
	p["parentApplicationId"] = firstNonEmptyString(stringValue(item["parentApplicationId"]), input.ApplicationID)
	if input.ExpectedAssetID != "" && input.ExpectedAssetID != p["parentApplicationId"] {
		return domain.Task{}, errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	// 旧部署在预览时没有项目，故在选择项目时单独固定其身份与版本。
	p["projectDigest"] = deploymentDigest(findObject(state.Projects, input.ProjectID))
	task.TargetName = stringValue(findObject(state.Servers, id)["name"])
	return task, nil
}

func (r *Runtime) CreateDeploymentAdoption(ctx context.Context, id string, input AdoptDeploymentInput) (domain.Task, error) {
	var task domain.Task
	err := r.Store.MutateState(ctx, func(s *domain.State) error {
		var err error
		task, err = prepareDeploymentAdoption(ctx, *s, id, input)
		if err != nil {
			return err
		}
		return enqueueTaskRequest(ctx, s, &task)
	})
	return task, err
}

func validDiscoveryName(name string) bool {
	return name != "" && strings.TrimSpace(name) == name && len(name) <= 200 && !strings.ContainsAny(name, "\r\n\x00")
}

func (r *Runtime) executeDeploymentAdoption(ctx context.Context, task domain.Task) (string, error) {
	p := task.Payload
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	srv := findObject(state.Servers, task.TargetID)
	if _, err := validateAdoption(state, task.TargetID, p); err != nil {
		return "", err
	}
	// 在同一个指纹已核验的 SSH 连接中盘点并按版本登记，避免重复读取整个集群。
	key, ok := r.serverSSHSecretMaterial(ctx, state, srv)
	if !ok {
		return "", errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := r.openTerminalSSH(ctx, srv, key)
	if err != nil {
		return "", err
	}
	defer client.Close()
	r.appendRuntimeMessage(task, "worker", "inspect", "info", "正在核对现有部署及服务版本")
	readCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	report, err := readDeploymentInventory(readCtx, client)
	cancel()
	if err != nil {
		return "", err
	}
	state, err = r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	candidate, err := verifySelectedInventory(state, task.TargetID, p, report)
	if err != nil {
		return "", err
	}
	if err = ctx.Err(); err != nil {
		return "", err
	}
	if stringValue(candidate["projectId"]) == "" {
		var expected string
		if err = claimRemoteDeployment(ctx, client, state, report, candidate, stringValue(p["projectId"]), stringValue(p["projectName"]), stringValue(p["applicationName"]), &expected); err != nil {
			return "", err
		}
		report, err = readDeploymentInventory(ctx, client)
		if err != nil || !verifiedClaim(candidate, findObjectBy(objectSlice(report["applications"]), "applicationId", stringValue(p["applicationId"])), expected) {
			return "", errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
		}
	}
	err = r.Store.MutateState(ctx, func(s *domain.State) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		return commitAdoption(s, task.TargetID, p, report)
	})
	if err != nil {
		return "", err
	}
	return "已核验并接管所选部署", nil
}
