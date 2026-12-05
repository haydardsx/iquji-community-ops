package application

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// Docker 由受控宿主管理；插件仅在已确认的安装或配置操作中申请补齐缺失环境。
func (r *Runtime) prepareSharedDocker(ctx context.Context, task domain.Task, input ServerRuntimeExecutionInput, metrics domain.Object) (domain.Object, error) {
	if metrics["docker"] == true {
		return metrics, nil
	}
	if metrics["dockerStatus"] != "missing" || metrics["ssh"] == false || !slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin"}, task.Action) {
		return nil, errors.New("SERVER_DOCKER_REQUIRED")
	}
	input.DockerInitializeOnly = true
	r.appendRuntimeMessage(task, "docker", "install", "info", "正在准备插件共用的 Docker Engine")
	if _, err := r.ServerRuntimeExecutor.InstallDockerEngine(ctx, input); err != nil {
		return nil, err
	}
	probe, err := r.refreshServerRuntimeAfterAction(ctx, input)
	if err != nil {
		return nil, err
	}
	metrics = objectMapFromAny(probe["metrics"])
	if metrics["docker"] != true {
		return nil, errors.New("SERVER_DOCKER_REQUIRED")
	}
	if err = r.Store.MutateState(ctx, func(state *domain.State) error {
		server := findObject(state.Servers, stringValue(input.Server["id"]))
		if server == nil {
			return errors.New("SERVER_NOT_FOUND")
		}
		environment := objectMapFromAny(server["sharedEnvironment"])
		if environment == nil {
			environment = domain.Object{}
		}
		environment["docker"] = domain.Object{"managed": true, "operationId": task.ID, "installedAt": domain.Now()}
		server["sharedEnvironment"] = environment
		return nil
	}); err != nil {
		return nil, err
	}
	return metrics, nil
}

func dockerInitializationScript(script string) string {
	lines := strings.Split(script, "\n")
	for i, line := range lines {
		if strings.HasPrefix(line, "conflicts=") {
			lines[i] = "conflicts=''"
		}
	}
	return "set -e\ndocker_presence=$(" + dockerPresenceCommand + ")\n" +
		"test \"$docker_presence\" = missing || { printf 'SERVER_DOCKER_REQUIRED\\n'; exit 7; }\n" + strings.Join(lines, "\n")
}
