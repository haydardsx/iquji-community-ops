package application

import (
	"context"
	"encoding/json"
	"errors"
	"path"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
	"golang.org/x/crypto/ssh"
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
	service, root := pluginServiceName(in.Instance), pluginRemoteRoot(in.Instance)
	defer func() {
		if executionErr != nil && pluginPreservesStopped(in) {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer cancel()
			if err := keepPluginStopped(cleanup, client, in); err != nil {
				executionErr = err
			}
		}
	}()
	exists := true
	if in.Action == "uninstall_plugin" {
		exists, err = remotePluginServiceExists(ctx, client, service)
		if err != nil {
			return nil, err
		}
	}
	if in.Action != "install_plugin" && exists {
		if err = assertPluginOwnership(ctx, client, in); err != nil {
			return nil, err
		}
	}
	if in.Action == "stop_plugin" || in.Action == "uninstall_plugin" {
		if err = guardRemoteTinySLBRemoval(ctx, client, in, exists); err != nil {
			return nil, err
		}
	}
	if in.Action == "uninstall_plugin" {
		if exists {
			if err = remoteRun(ctx, client, "docker service rm "+shellQuote(service)); err != nil {
				return nil, errors.New("PLUGIN_REMOVE_FAILED")
			}
		}
		return domain.Object{"status": "uninstalled"}, nil
	}
	if in.Action == "stop_plugin" {
		if replicas, queryErr := remotePluginReplicas(ctx, client, service); queryErr != nil {
			return nil, queryErr
		} else if replicas > 0 {
			if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
				return nil, err
			}
			if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
				return nil, errors.New("PLUGIN_STOP_FAILED")
			}
		}
		return domain.Object{"status": "stopped"}, nil
	}
	if in.Action == "invoke_plugin_action" {
		return pluginRPC(ctx, client, in, "plugin.invoke", domain.Object{"action": in.PluginAction, "arguments": in.Arguments})
	}
	args, config, err := e.builtinConfiguration(ctx, client, in)
	if err != nil {
		return nil, err
	}
	if in.Action == "upgrade_plugin" {
		previous, readErr := remoteOutput(ctx, client, "docker service inspect --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}' "+shellQuote(service))
		if readErr != nil {
			return nil, errors.New("PLUGIN_SNAPSHOT_FAILED")
		}
		in.Instance = cloneObject(in.Instance)
		in.Instance["previousImage"] = strings.TrimSpace(previous)
		_, previousConfig, previousErr := e.builtinConfiguration(ctx, client, PluginExecutionInput{Instance: in.Instance, Server: in.Server, Manifest: in.Manifest, Config: objectMapFromAny(in.Instance["config"])})
		if previousErr != nil {
			return nil, previousErr
		}
		in.Instance["config"] = previousConfig
		if err = snapshotPluginUpgrade(ctx, client, in); err != nil {
			return nil, err
		}
	}
	rollback := func(cause error) (domain.Object, error) {
		if in.Action == "upgrade_plugin" {
			if er := rollbackPluginUpgrade(ctx, client, in); er != nil {
				return nil, er
			}
		}
		return nil, cause
	}
	if in.Action == "install_plugin" || in.Action == "upgrade_plugin" {
		if err = remoteRun(ctx, client, "install -d -m 0700 "+shellQuote(root+"/rpc")+" "+shellQuote(root+"/data")); err != nil {
			return rollback(errors.New("PLUGIN_DIRECTORY_FAILED"))
		}
		image, buildErr := e.prepareBuiltinImage(ctx, client, in)
		if buildErr != nil {
			return rollback(buildErr)
		}
		if in.Action == "upgrade_plugin" {
			err = remoteRun(ctx, client, "docker service update --no-resolve-image --detach=false --replicas 1 --image "+shellQuote(image)+" "+shellQuote(service))
		} else if _, inspectErr := remoteOutput(ctx, client, "docker service inspect --format '{{.ID}}' "+shellQuote(service)); inspectErr == nil {
			err = assertPluginOwnership(ctx, client, in)
		} else {
			err = remoteRun(ctx, client, shellQuotedArguments(append(args, image)))
		}
		if err != nil {
			return rollback(errors.New("PLUGIN_SERVICE_CREATE_FAILED"))
		}
	} else if in.Action == "start_plugin" || pluginPreservesStopped(in) {
		if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=1")); err != nil {
			return nil, errors.New("PLUGIN_START_FAILED")
		}
	}
	if err = waitPluginHandshake(ctx, client, in); err == nil {
		params, parameterErr := certificateConfigurationParameters(in, config)
		if parameterErr != nil {
			err = parameterErr
		} else {
			_, err = pluginRPC(ctx, client, in, "plugin.configure", params)
		}
	}
	if err == nil {
		_, err = pluginRPC(ctx, client, in, "plugin.start", domain.Object{})
	}
	var health domain.Object
	if err == nil {
		health, err = pluginRPC(ctx, client, in, "plugin.health", domain.Object{})
		if err == nil && health["status"] != "healthy" {
			err = errors.New("PLUGIN_HEALTH_FAILED")
		}
	}
	if err != nil {
		return rollback(err)
	}
	if in.Action == "upgrade_plugin" {
		_ = remoteRun(ctx, client, "rm -rf -- "+shellQuote(root+"/rollback-data"))
	}
	state := "running"
	if pluginPreservesStopped(in) {
		if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
			return nil, err
		}
		if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
			return nil, errors.New("PLUGIN_STOP_FAILED")
		}
		state = "stopped"
		health = domain.Object{"status": "stopped"}
	}
	result = domain.Object{"status": state, "version": in.Manifest.Version, "health": health, "checkedAt": domain.Now()}
	if in.Manifest.ID == "iquops-tinyslb" {
		result["tinyslbSocket"] = root + "/rpc/plugin.sock"
	}
	return result, nil
}

func (e *BuiltinPluginExecutor) builtinConfiguration(ctx context.Context, client *ssh.Client, in PluginExecutionInput) ([]string, domain.Object, error) {
	status, err := readRemoteSwarmStatus(ctx, client, e.Config.SwarmNetwork)
	if err != nil || !status.Active || !status.ControlAvailable {
		return nil, nil, errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
	}
	root := pluginRemoteRoot(in.Instance)
	args := []string{"docker", "service", "create", "--no-resolve-image", "--detach=true", "--name", pluginServiceName(in.Instance), "--replicas", "1", "--constraint", "node.id==" + status.NodeID, "--read-only", "--cap-drop", "ALL", "--network", e.Config.SwarmNetwork, "--mount", "type=bind,source=" + root + "/rpc,target=/run/iquops", "--mount", "type=bind,source=" + root + "/data,target=/var/lib/iquops-plugin", "--env", "IQUOPS_PLUGIN_SOCKET=/run/iquops/plugin.sock", "--env", "IQUOPS_PLUGIN_DATA=/var/lib/iquops-plugin", "--label", "iquops.owner=iquops", "--label", "iquops.plugin-instance=" + stringValue(in.Instance["id"]), "--label", "iquops.plugin-id=" + in.Manifest.ID}
	if in.Manifest.ID == "iquops-health" {
		return healthPluginConfiguration(args, in)
	}
	if in.Manifest.ID == "iquops-cert" {
		socket := tinySLBSocket(in.Server)
		if !path.IsAbs(socket) || path.Clean(socket) != socket || strings.ContainsAny(socket, "\r\n\x00,") {
			return nil, nil, errors.New("CERTIFICATE_GATEWAY_REQUIRED")
		}
		for index := range args {
			if index > 0 && args[index-1] == "--network" {
				args[index] = "name=" + e.Config.SwarmNetwork + ",alias=" + certificateResponderAlias(in.Server)
			}
		}
		args = append(args, "--mount", "type=bind,source="+path.Dir(socket)+",target=/run/iquops-gateway,readonly")
		config, configErr := certificateAuthorityConfig(in.Config)
		if configErr != nil {
			return nil, nil, configErr
		}
		config.OwnerID = stringValue(in.Instance["id"])
		httpAddress, httpsAddress, addressErr := certificateGatewayAddresses(in.Server, e.Config.TraefikHTTPPort, e.Config.TraefikHTTPSPort)
		if addressErr != nil {
			return nil, nil, addressErr
		}
		config.Gateways = []certplugin.Gateway{{ID: stringValue(in.Server["id"]), Socket: "/run/iquops-gateway/" + path.Base(socket), HTTPAddress: httpAddress, HTTPSAddress: httpsAddress}}
		if err = config.Validate(); err != nil {
			return nil, nil, err
		}
		raw, _ := json.Marshal(config)
		var object domain.Object
		_ = json.Unmarshal(raw, &object)
		return args, object, nil
	}
	gateway, err := e.gatewayForPlugin(ctx, client, in, status.NodeID)
	if err != nil {
		return nil, nil, err
	}
	container := objectMapFromAny(objectMapFromAny(objectMapFromAny(gateway["Spec"])["TaskTemplate"])["ContainerSpec"])
	mounts := objectSlice(container["Mounts"])
	dynamic, certificates := "", ""
	for _, mount := range mounts {
		if mount["Type"] != "bind" {
			continue
		}
		if mount["Source"] == traefikRemoteRoot+"/dynamic" && mount["Target"] == traefikRemoteRoot+"/dynamic" {
			dynamic = stringValue(mount["Target"])
		}
		if mount["Source"] == traefikRemoteRoot+"/certificates" {
			certificates = stringValue(mount["Target"])
		}
	}
	configured := false
	for _, argument := range objectStringSlice(container["Args"]) {
		if argument == "--providers.file.directory="+dynamic {
			configured = true
		}
	}
	if dynamic == "" || certificates == "" || !configured || !path.IsAbs(certificates) || strings.ContainsAny(certificates, "\r\n\x00,") {
		return nil, nil, errors.New("GATEWAY_ADOPTION_MAINTENANCE_REQUIRED")
	}
	httpAddress, httpsAddress, err := certificateGatewayAddresses(in.Server, e.Config.TraefikHTTPPort, e.Config.TraefikHTTPSPort)
	if err != nil {
		return nil, nil, err
	}
	args = append(args, "--mount", "type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock,readonly", "--env", "IQUOPS_TINYSLB_DOCKER_SOCKET=/var/run/docker.sock", "--env", "IQUOPS_TINYSLB_CHALLENGE_URL=http://"+certificateResponderAlias(in.Server)+":9180", "--mount", "type=bind,source="+traefikRemoteRoot+"/dynamic,target="+dynamic, "--mount", "type=bind,source="+traefikRemoteRoot+"/certificates,target="+certificates, "--env", "IQUOPS_TINYSLB_DYNAMIC_DIR="+dynamic, "--env", "IQUOPS_TINYSLB_CERTIFICATE_DIR="+certificates, "--env", "IQUOPS_TINYSLB_HTTP_ADDRESS="+httpAddress, "--env", "IQUOPS_TINYSLB_HTTPS_ADDRESS="+httpsAddress)
	return args, in.Config, nil
}

func certificateResponderAlias(server domain.Object) string {
	return "iquops-cert-" + safeName(stringValue(server["id"]))
}
