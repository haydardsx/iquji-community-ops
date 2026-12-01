package application

import (
	"context"
	"errors"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"regexp"
	"strings"
	"time"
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
	if report == nil || report["fingerprint"] != srv["sshHostFingerprint"] {
		return domain.Object{"serverId": id, "status": "unscanned", "applications": []domain.Object{}}, nil
	}
	return report, nil
}

func (r *Runtime) discoverAfterConnection(ctx context.Context, id string) {
	// 发现失败单独记录，SSH 指纹确认和运行环境探测仍保留各自结果。
	_, _ = r.RefreshDeploymentDiscovery(ctx, id)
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
	started := domain.Now()
	remote, readErr := r.ReadServerDeployments(ctx, id)
	var result domain.Object
	err = r.Store.MutateState(ctx, func(s *domain.State) error {
		current := findObject(s.Servers, id)
		if current == nil || current["sshHostFingerprint"] != fingerprint || current["publicHost"] != srv["publicHost"] || current["port"] != srv["port"] {
			return errors.New("SERVER_CONNECTION_CHANGED")
		}
		prior := findObject(s.DeploymentDiscoveries, id)
		if prior != nil && observedAfter(stringValue(prior["startedAt"]), started) {
			result = prior
			return nil
		}
		if readErr != nil {
			result = cloneObject(prior)
			if result == nil || result["fingerprint"] != fingerprint {
				result = domain.Object{"applications": []domain.Object{}}
			}
			result["status"] = "unavailable"
			result["errorCode"] = stableErrorCode(readErr, "DEPLOYMENT_DISCOVERY_FAILED")
		} else {
			result = cloneObject(remote)
			if result == nil {
				return errors.New("DEPLOYMENT_DISCOVERY_FAILED")
			}
			result["certResolver"] = managedTraefikResolver(r.Config.TraefikCertResolver)
			if result["status"] == "complete" || result["status"] == "manager_required" {
				mergeDiscovery(s, current, result)
			}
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
	ApplicationID   string `json:"applicationId"`
	ProjectID       string `json:"projectId"`
	ProjectName     string `json:"projectName"`
	ApplicationName string `json:"applicationName"`
	Revision        string `json:"revision"`
}

func (r *Runtime) CreateDeploymentAdoption(ctx context.Context, id string, input AdoptDeploymentInput) (domain.Task, error) {
	if !discoveryID.MatchString(input.ApplicationID) || !discoveryID.MatchString(input.ProjectID) || !validDiscoveryName(input.ProjectName) || !validDiscoveryName(input.ApplicationName) || !discoveryID.MatchString(input.Revision) {
		return domain.Task{}, errors.New("DEPLOYMENT_ADOPTION_INVALID")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return domain.Task{}, err
	}
	server := findObject(state.Servers, id)
	if server == nil {
		return domain.Task{}, errors.New("SERVER_NOT_FOUND")
	}
	return r.CreateTask(ctx, "adopt_server_deployment", "server", id, stringValue(server["name"]), domain.Object{"applicationId": input.ApplicationID, "projectId": input.ProjectID, "projectName": input.ProjectName, "applicationName": input.ApplicationName, "revision": input.Revision, "fingerprint": server["sshHostFingerprint"]})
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
	if srv == nil || stringValue(srv["sshHostFingerprint"]) == "" || srv["sshHostFingerprint"] != p["fingerprint"] {
		return "", errors.New("SERVER_CONNECTION_CHANGED")
	}
	if proj := findObject(state.Projects, stringValue(p["projectId"])); proj != nil && proj["name"] != p["projectName"] {
		return "", errors.New("DEPLOYMENT_PROJECT_CONFLICT")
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
	candidate := findObjectBy(objectSlice(report["applications"]), "applicationId", stringValue(p["applicationId"]))
	if report["status"] != "complete" || candidate == nil || candidate["conflict"] == true || stringValue(candidate["conflict"]) != "" {
		return "", errors.New("DEPLOYMENT_ADOPTION_UNAVAILABLE")
	}
	if app := findObject(state.Applications, stringValue(p["applicationId"])); app != nil && (app["projectId"] != p["projectId"] || stringValue(deployedLocation(app)["deploymentClusterId"]) != "" && deployedLocation(app)["deploymentClusterId"] != report["clusterId"]) {
		return "", errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	if stringValue(candidate["projectId"]) != "" {
		if candidate["projectId"] != p["projectId"] || candidate["applicationName"] != p["applicationName"] || candidate["projectName"] != p["projectName"] {
			return "", errors.New("DEPLOYMENT_REVISION_CONFLICT")
		}
	} else {
		if candidate["revision"] != p["revision"] {
			return "", errors.New("DEPLOYMENT_REVISION_CONFLICT")
		}
		if err = claimRemoteDeployment(ctx, client, state, report, candidate, stringValue(p["projectId"]), stringValue(p["projectName"]), stringValue(p["applicationName"])); err != nil {
			return "", err
		}
		r.appendRuntimeMessage(task, "worker", "claim", "info", "服务器已接受部署归属，正在回读项目与应用")
	}
	refresh := func() (domain.Object, error) { return r.RefreshDeploymentDiscovery(ctx, task.TargetID) }
	result, err := refresh()
	if err != nil && ctx.Err() == nil {
		r.appendRuntimeMessage(task, "worker", "verify", "warn", "本次回读未完成，正在重新连接并核验归属")
		result, err = refresh()
	}
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
	}
	found := findObjectBy(objectSlice(result["applications"]), "applicationId", stringValue(p["applicationId"]))
	if found == nil || found["projectId"] != p["projectId"] || found["importState"] != "managed" {
		return "", errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
	}
	return "已核验部署归属并恢复项目与应用", nil
}
