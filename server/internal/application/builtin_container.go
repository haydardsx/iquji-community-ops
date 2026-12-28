package application

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func builtinContainer(id string) bool {
	return id == "iquops-tinyslb" || id == "iquops-cert"
}

func assertContainerOwnership(ctx context.Context, client *ssh.Client, in PluginExecutionInput, name string) error {
	output, err := remoteOutput(ctx, client, "docker container inspect --format '{{json .Config.Labels}}' "+shellQuote(name))
	var labels map[string]string
	if err != nil || json.Unmarshal([]byte(output), &labels) != nil || labels["iquops.owner"] != "iquops" || labels["iquops.plugin-instance"] != stringValue(in.Instance["id"]) || labels["iquops.plugin-id"] != in.Manifest.ID {
		return errors.New("PLUGIN_SERVICE_OWNERSHIP_MISMATCH")
	}
	return nil
}

func remoteContainerRunning(ctx context.Context, client *ssh.Client, name string) (bool, error) {
	out, err := remoteOutput(ctx, client, "docker container inspect --format '{{.State.Running}}' "+shellQuote(name))
	value := strings.TrimSpace(out)
	if err != nil || value != "true" && value != "false" {
		return false, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
	}
	return value == "true", nil
}

// 两个插件都可先安装。目录及桥接网络在本机创建，HTTP-01 只通过受限接口安装证书。
func (e *BuiltinPluginExecutor) builtinContainerConfiguration(in PluginExecutionInput) ([]string, domain.Object, error) {
	root := pluginRemoteRoot(in.Instance)
	args := []string{"docker", "container", "run", "-d", "--name", pluginServiceName(in.Instance), "--restart", "unless-stopped",
		"--network", gatewayBridge, "--read-only", "--cap-drop", "ALL",
		"--mount", "type=bind,source=" + root + "/rpc,target=/run/iquops",
		"--mount", "type=bind,source=" + root + "/data,target=/var/lib/iquops-plugin",
		"--env", "IQUOPS_PLUGIN_SOCKET=/run/iquops/plugin.sock", "--env", "IQUOPS_PLUGIN_DATA=/var/lib/iquops-plugin",
		"--label", "iquops.owner=iquops", "--label", "iquops.plugin-instance=" + stringValue(in.Instance["id"]), "--label", "iquops.plugin-id=" + in.Manifest.ID}
	traefik := withTraefikLogStep(TraefikRuntimeExecutionInput{Service: e.Config.TraefikService})
	mount := "type=bind,source=" + certificateSocketDir + ",target=/run/iquops-gateway"
	if in.Manifest.ID == "iquops-cert" {
		args = append(args, "--network-alias", certificateResponderAlias(in.Server), "--mount", mount+",readonly")
		config, err := certificateAuthorityConfig(in.Config)
		if err != nil {
			return nil, nil, err
		}
		config.OwnerID = stringValue(in.Instance["id"])
		config.Gateways = []certplugin.Gateway{{ID: stringValue(in.Server["id"]), Socket: certificateSocket, HTTPAddress: traefik.Service + ":80", HTTPSAddress: traefik.Service + ":443"}}
		if err = config.Validate(); err != nil {
			return nil, nil, err
		}
		raw, err := json.Marshal(config)
		if err != nil {
			return nil, nil, err
		}
		var value domain.Object
		if err = json.Unmarshal(raw, &value); err != nil {
			return nil, nil, err
		}
		return args, value, nil
	}
	if in.Manifest.ID != "iquops-tinyslb" || stringValue(in.Config["driver"]) != "" && in.Config["driver"] != "traefik" {
		return nil, nil, errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
	}
	dynamic := traefikRemoteRoot + "/dynamic"
	args = append(args, "--mount", mount, "--env", "IQUOPS_TINYSLB_CERTIFICATE_SOCKET="+certificateSocket,
		"--env", "IQUOPS_TINYSLB_CHALLENGE_URL=http://"+certificateResponderAlias(in.Server)+":9180",
		"--mount", "type=bind,source="+dynamic+",target="+dynamic,
		"--mount", "type=bind,source="+traefikRemoteRoot+"/certificates,target=/certificates",
		"--env", "IQUOPS_TINYSLB_DYNAMIC_DIR="+dynamic, "--env", "IQUOPS_TINYSLB_CERTIFICATE_DIR=/certificates",
		"--env", "IQUOPS_TINYSLB_HTTP_ADDRESS="+traefik.Service+":80", "--env", "IQUOPS_TINYSLB_HTTPS_ADDRESS="+traefik.Service+":443")
	return args, in.Config, nil
}

func (e *BuiltinPluginExecutor) executeContainer(ctx context.Context, client *ssh.Client, in PluginExecutionInput) (result domain.Object, operationErr error) {
	name, root := pluginServiceName(in.Instance), pluginRemoteRoot(in.Instance)
	exists, err := remoteContainerExists(ctx, client, name)
	if err != nil {
		return nil, err
	}
	if exists {
		if err = assertPluginOwnership(ctx, client, in); err != nil {
			return nil, err
		}
	} else if in.Action != "install_plugin" && in.Action != "uninstall_plugin" {
		return nil, errors.New("PLUGIN_SERVICE_OWNERSHIP_MISMATCH")
	}
	if in.Action == "stop_plugin" || in.Action == "uninstall_plugin" {
		if err = guardRemoteTinySLBRemoval(ctx, client, in, exists); err != nil {
			return nil, err
		}
		if exists {
			if err = stopBuiltinContainer(ctx, client, in); err != nil {
				return nil, err
			}
			if in.Action == "uninstall_plugin" {
				if err = remoteRun(ctx, client, "docker container rm "+shellQuote(name)); err != nil {
					return nil, errors.New("PLUGIN_REMOVE_FAILED")
				}
			}
		}
		if in.Action == "uninstall_plugin" {
			return domain.Object{"status": "uninstalled"}, nil
		}
		return domain.Object{"status": "stopped"}, nil
	}
	if in.Action == "invoke_plugin_action" {
		return pluginRPC(ctx, client, in, "plugin.invoke", domain.Object{"action": in.PluginAction, "arguments": in.Arguments})
	}
	args, config, err := e.builtinContainerConfiguration(in)
	if err != nil {
		return nil, err
	}
	params, err := certificateConfigurationParameters(in, config)
	if err != nil {
		return nil, err
	}
	var image string
	if !exists || in.Action == "upgrade_plugin" {
		script := "set -e\ninstall -d -m 0700 " + shellQuotedArguments([]string{root + "/rpc", root + "/data", certificateSocketDir}) + "\n" + gatewayBridgeScript()
		if err = remoteRun(ctx, client, script); err != nil {
			return nil, errors.New("PLUGIN_DIRECTORY_FAILED")
		}
		if image, err = e.prepareBuiltinImage(ctx, client, in); err != nil {
			return nil, err
		}
	}
	if in.Manifest.ID == "iquops-tinyslb" {
		if _, err = e.gatewayForPlugin(ctx, client, in); err != nil {
			return nil, err
		}
	}
	if in.Action == "upgrade_plugin" {
		if err = snapshotBuiltinContainer(ctx, client, in); err != nil {
			return nil, err
		}
		defer func() {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
			defer cancel()
			if operationErr != nil {
				if err := restoreBuiltinContainer(cleanup, client, in); err != nil {
					operationErr = err
				}
				return
			}
			if err := remoteRun(cleanup, client, "docker container rm "+shellQuote(name+"-previous")+" && rm -rf -- "+shellQuote(root+"/rollback-data")); err != nil {
				// 新版本已经核验生效，清理失败不能使本地继续记录旧版本。
				result["snapshotCleanupPending"] = true
			}
		}()
	}
	if image != "" {
		if err = remoteRun(ctx, client, shellQuotedArguments(append(args, image))); err != nil {
			return nil, errors.New("PLUGIN_SERVICE_CREATE_FAILED")
		}
	} else if in.Action == "start_plugin" || pluginPreservesStopped(in) || in.Action == "install_plugin" {
		if err = remoteRun(ctx, client, "docker container start "+shellQuote(name)); err != nil {
			return nil, errors.New("PLUGIN_START_FAILED")
		}
	}
	if pluginPreservesStopped(in) {
		defer func() {
			if operationErr != nil {
				cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
				defer cancel()
				if err := remoteRun(cleanup, client, "docker container stop "+shellQuote(name)); err != nil {
					operationErr = errors.New("PLUGIN_STOP_FAILED")
				}
			}
		}()
	}
	if err = waitPluginHandshake(ctx, client, in); err != nil {
		return nil, err
	}
	if _, err = pluginRPC(ctx, client, in, "plugin.configure", params); err != nil {
		return nil, err
	}
	if _, err = pluginRPC(ctx, client, in, "plugin.start", domain.Object{}); err != nil {
		return nil, err
	}
	health, err := pluginRPC(ctx, client, in, "plugin.health", domain.Object{})
	if err != nil {
		return nil, err
	}
	if health["status"] != "healthy" {
		return nil, errors.New("PLUGIN_HEALTH_FAILED")
	}
	state := "running"
	if pluginPreservesStopped(in) {
		if err = stopBuiltinContainer(ctx, client, in); err != nil {
			return nil, err
		}
		state = "stopped"
		health = domain.Object{"status": state}
	}
	health["runtimeKind"] = "docker"
	result = domain.Object{"status": state, "version": in.Manifest.Version, "health": health, "checkedAt": domain.Now()}
	if in.Manifest.ID == "iquops-tinyslb" {
		result["tinyslbSocket"] = root + "/rpc/plugin.sock"
	}
	return result, nil
}

func stopBuiltinContainer(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	name := pluginServiceName(in.Instance)
	running, err := remoteContainerRunning(ctx, client, name)
	if err != nil || !running {
		return err
	}
	if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
		return err
	}
	if err = remoteRun(ctx, client, "docker container stop "+shellQuote(name)); err != nil {
		return errors.New("PLUGIN_STOP_FAILED")
	}
	return nil
}

// 保留原容器和私有数据，直到新容器通过握手、配置与健康检查。
func snapshotBuiltinContainer(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	name, root := pluginServiceName(in.Instance), pluginRemoteRoot(in.Instance)
	if exists, err := remoteContainerExists(ctx, client, name+"-previous"); err != nil || exists {
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	if err := stopBuiltinContainer(ctx, client, in); err != nil {
		return err
	}
	script := pluginSnapshotCommand(root) + "\ndocker container rename " + shellQuote(name) + " " + shellQuote(name+"-previous")
	if err := remoteRun(ctx, client, script); err != nil {
		if !pluginPreservesStopped(in) {
			_ = remoteRun(ctx, client, "docker container start "+shellQuote(name))
		}
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	return nil
}

func restoreBuiltinContainer(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	name, root := pluginServiceName(in.Instance), pluginRemoteRoot(in.Instance)
	failed := errors.New("PLUGIN_ROLLBACK_FAILED")
	if err := assertContainerOwnership(ctx, client, in, name+"-previous"); err != nil {
		return failed
	}
	exists, err := remoteContainerExists(ctx, client, name)
	if err != nil {
		return failed
	}
	if exists {
		if assertPluginOwnership(ctx, client, in) != nil || remoteRun(ctx, client, "docker container rm -f "+shellQuote(name)) != nil {
			return failed
		}
	}
	script := pluginRestoreCommand(root, safeName(domain.NewID("snapshot"))) + "\ndocker container rename " + shellQuote(name+"-previous") + " " + shellQuote(name)
	if remoteRun(ctx, client, script) != nil {
		return failed
	}
	if pluginPreservesStopped(in) {
		return nil
	}
	in.Manifest.Version = stringValue(in.Instance["version"])
	if remoteRun(ctx, client, "docker container start "+shellQuote(name)) != nil || waitPluginHandshake(ctx, client, in) != nil {
		return failed
	}
	health, err := pluginRPC(ctx, client, in, "plugin.health", domain.Object{})
	if err != nil || health["status"] != "healthy" {
		return failed
	}
	return nil
}
