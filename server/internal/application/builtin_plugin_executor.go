package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

type BuiltinPluginExecutor struct{ Config platform.Config }

func NewBuiltinPluginExecutor(config platform.Config) *BuiltinPluginExecutor {
	return &BuiltinPluginExecutor{Config: config}
}

func (e *BuiltinPluginExecutor) Execute(ctx context.Context, in PluginExecutionInput) (result domain.Object, executionErr error) {
	if in.Manifest.ID != "iquops-cert" && in.Manifest.ID != "iquops-tinyslb" && in.Manifest.ID != "iquops-health" {
		return nil, errors.New("PLUGIN_BUILTIN_OPERATION_UNSUPPORTED")
	}
	if !applicationResourceName.MatchString(stringValue(in.Instance["id"])) {
		return nil, errors.New("PLUGIN_INSTANCE_INVALID")
	}
	if err := in.Manifest.Validate(true); err != nil {
		return nil, err
	}
	// 安装与升级包含跨网络传输，给慢速连接保留有界的上传时间。
	timeout := 5 * time.Minute
	if in.Action == "install_plugin" || in.Action == "upgrade_plugin" {
		timeout = 15 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return nil, errors.New("PLUGIN_SSH_UNAVAILABLE")
	}
	defer client.Close()
	if builtinContainer(in.Manifest.ID) {
		return e.executeContainer(ctx, client, in)
	}
	service := pluginServiceName(in.Instance)
	// 独立监控 Agent 未接管的旧服务，仅保留明确请求的停止和卸载。
	if in.Action != "stop_plugin" && in.Action != "uninstall_plugin" {
		return nil, errors.New("PLUGIN_BUILTIN_OPERATION_UNSUPPORTED")
	}
	exists, err := remotePluginServiceExists(ctx, client, service)
	if err != nil {
		return nil, err
	}
	if exists {
		if err = assertPluginOwnership(ctx, client, in); err != nil {
			return nil, err
		}
		if in.Action == "uninstall_plugin" {
			if err = remoteRun(ctx, client, "docker service rm "+shellQuote(service)); err != nil {
				return nil, errors.New("PLUGIN_REMOVE_FAILED")
			}
		} else {
			replicas, queryErr := remotePluginReplicas(ctx, client, service)
			if queryErr != nil {
				return nil, queryErr
			}
			if replicas > 0 {
				if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
					return nil, err
				}
				if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
					return nil, errors.New("PLUGIN_STOP_FAILED")
				}
			}
		}
	}
	if in.Action == "uninstall_plugin" {
		return domain.Object{"status": "uninstalled"}, nil
	}
	return domain.Object{"status": "stopped"}, nil
}

func certificateResponderAlias(server domain.Object) string {
	return "iquops-cert-" + safeName(stringValue(server["id"]))
}
