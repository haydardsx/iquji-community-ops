package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
	"github.com/haydardsx/iquji-community-ops/server/internal/pluginhost"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"golang.org/x/crypto/ssh"
)

type PluginExecutionInput struct {
	builtin            bool
	PreviousHostPolicy pluginhost.Policy
	HostPolicy         pluginhost.Policy
	OperationID        string
	Server             domain.Object
	SSHKey             string
	Instance           domain.Object
	Manifest           plugins.Manifest
	Action             string
	Config             domain.Object
	Permissions        []string
	PluginAction       string
	Arguments          domain.Object
}
type PluginExecutor interface {
	Execute(context.Context, PluginExecutionInput) (domain.Object, error)
}

// ReadOnlyPluginActionExecutor 执行首页摘要 action，不创建任务或调整插件授权。
type ReadOnlyPluginActionExecutor interface {
	ExecuteReadOnlyPluginAction(context.Context, PluginExecutionInput) (domain.Object, error)
}

type SystemPluginExecutor struct{ Config platform.Config }

func NewSystemPluginExecutor(config ...platform.Config) *SystemPluginExecutor {
	e := &SystemPluginExecutor{}
	if len(config) > 0 {
		e.Config = config[0]
	}
	return e
}

func pluginServiceName(instance domain.Object) string {
	return "iquops-plugin-" + safeName(stringValue(instance["id"]))
}
func pluginRemoteRoot(instance domain.Object) string {
	return path.Join("/opt/iquops/plugins", stringValue(instance["id"]))
}

func (e *SystemPluginExecutor) Execute(ctx context.Context, in PluginExecutionInput) (result domain.Object, executionErr error) {
	if !applicationResourceName.MatchString(stringValue(in.Instance["id"])) {
		return nil, errors.New("PLUGIN_INSTANCE_INVALID")
	}
	if err := in.Manifest.Validate(false); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return nil, errors.New("PLUGIN_SSH_UNAVAILABLE")
	}
	defer client.Close()
	service := pluginServiceName(in.Instance)
	serviceExists := true
	if in.Action == "uninstall_plugin" {
		serviceExists, err = remotePluginServiceExists(ctx, client, service)
		if err != nil {
			return nil, err
		}
	}
	if in.Action != "install_plugin" && serviceExists {
		if err = assertPluginOwnership(ctx, client, in); err != nil {
			return nil, err
		}
	}
	defer func() {
		if executionErr != nil {
			rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer cancel()
			if policyErr := writePluginHostPolicy(rollbackCtx, client, in, in.PreviousHostPolicy); policyErr != nil {
				executionErr = errors.New("PLUGIN_HOST_ROLLBACK_FAILED")
			}
			if pluginPreservesStopped(in) {
				if err := keepPluginStopped(rollbackCtx, client, in); err != nil {
					executionErr = err
				}
			}
		}
	}()
	if in.Action == "stop_plugin" || in.Action == "uninstall_plugin" {
		if err = e.preparePluginHost(ctx, client, in); err != nil {
			return nil, err
		}
	}
	if in.Action == "uninstall_plugin" {
		if !serviceExists {
			return domain.Object{"status": "uninstalled", "version": in.Manifest.Version}, nil
		}
		_, err = remoteOutput(ctx, client, "docker service rm "+shellQuote(service))
		if err != nil {
			return nil, errors.New("PLUGIN_REMOVE_FAILED")
		}
		return domain.Object{"status": "uninstalled", "version": in.Manifest.Version}, nil
	}
	if in.Action == "stop_plugin" {
		if replicas, queryErr := remotePluginReplicas(ctx, client, service); queryErr != nil {
			return nil, queryErr
		} else if replicas == 0 {
			return domain.Object{"status": "stopped", "version": in.Manifest.Version}, nil
		}
		if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
			return nil, err
		}
		if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
			return nil, errors.New("PLUGIN_STOP_FAILED")
		}
		return domain.Object{"status": "stopped", "version": in.Manifest.Version}, nil
	}
	if in.Action == "upgrade_plugin" {
		if err = snapshotPluginUpgrade(ctx, client, in); err != nil {
			return nil, err
		}
	}
	if err = e.preparePluginHost(ctx, client, in); err != nil {
		if in.Action == "upgrade_plugin" {
			if rollbackErr := rollbackPluginUpgrade(ctx, client, in); rollbackErr != nil {
				return nil, rollbackErr
			}
		}
		return nil, err
	}
	if in.Action == "install_plugin" || in.Action == "upgrade_plugin" {
		if err = prepareRemotePlugin(ctx, client, in); err != nil {
			if in.Action == "upgrade_plugin" {
				if rollbackErr := rollbackPluginUpgrade(ctx, client, in); rollbackErr != nil {
					return nil, rollbackErr
				}
			}
			return nil, err
		}
	} else if in.Action == "start_plugin" || pluginPreservesStopped(in) {
		if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=1")); err != nil {
			return nil, errors.New("PLUGIN_START_FAILED")
		}
	}
	if in.Action == "invoke_plugin_action" {
		return pluginRPC(ctx, client, in, "plugin.invoke", domain.Object{"action": in.PluginAction, "arguments": in.Arguments})
	}
	if err = waitPluginHandshake(ctx, client, in); err == nil {
		_, err = pluginRPC(ctx, client, in, "plugin.configure", domain.Object{"config": in.Config, "permissions": in.Permissions})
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
		if in.Action == "upgrade_plugin" {
			if rollbackErr := rollbackPluginUpgrade(ctx, client, in); rollbackErr != nil {
				return nil, rollbackErr
			}
		}
		return nil, err
	}
	if in.Action == "upgrade_plugin" {
		// 新版本已经核验生效；旧快照清理失败不能把本地版本错误回写成旧版。
		_ = remoteRun(ctx, client, "rm -rf -- "+shellQuote(pluginRemoteRoot(in.Instance)+"/rollback-data"))
	}
	status := "running"
	if pluginPreservesStopped(in) {
		if _, err = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{}); err != nil {
			return nil, err
		}
		if err = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
			return nil, errors.New("PLUGIN_STOP_FAILED")
		}
		policy := in.HostPolicy
		policy.Permissions, policy.Secrets, policy.Assets = nil, nil, nil
		if err = writePluginHostPolicy(ctx, client, in, policy); err != nil {
			return nil, err
		}
		status = "stopped"
		health = domain.Object{"status": "stopped"}
	}
	return domain.Object{"status": status, "version": in.Manifest.Version, "health": health, "checkedAt": domain.Now()}, nil
}

// ExecuteReadOnlyPluginAction 通过现有插件 RPC 读取摘要，路径中不安装、配置或重启远端服务。
func (e *SystemPluginExecutor) ExecuteReadOnlyPluginAction(ctx context.Context, in PluginExecutionInput) (domain.Object, error) {
	if in.Action != "invoke_plugin_action" || in.Manifest.Validate(false) != nil {
		return nil, errors.New("PLUGIN_HOME_ACTION_INVALID")
	}
	var declared *plugins.Action
	for index := range in.Manifest.Actions {
		if in.Manifest.Actions[index].ID == in.PluginAction {
			declared = &in.Manifest.Actions[index]
			break
		}
	}
	if declared == nil || !declared.ReadOnly || !strings.Contains(strings.ToLower(declared.Permission), "read") {
		return nil, errors.New("PLUGIN_HOME_ACTION_INVALID")
	}
	if err := validatePluginAction(in.Manifest, in.Instance, PluginOperationInput{PluginAction: in.PluginAction, Arguments: in.Arguments}); err != nil {
		return nil, err
	}
	if in.OperationID == "" {
		in.OperationID = domain.NewID("home")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return nil, errors.New("PLUGIN_SSH_UNAVAILABLE")
	}
	defer client.Close()
	if err = assertPluginOwnership(ctx, client, in); err != nil {
		return nil, err
	}
	return pluginRPC(ctx, client, in, "plugin.invoke", domain.Object{"action": in.PluginAction, "arguments": in.Arguments})
}

func prepareRemotePlugin(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	status, err := readRemoteSwarmStatus(ctx, client, "")
	if err != nil || !status.Active || !status.ControlAvailable {
		return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
	}
	root := pluginRemoteRoot(in.Instance)
	// 目录仅挂载到本实例，第三方插件既不挂载 Docker socket，也不获得宿主根目录。
	if err = remoteRun(ctx, client, "install -d -m 0700 -o 65532 -g 65532 "+shellQuote(root+"/rpc")+" "+shellQuote(root+"/data")); err != nil {
		return errors.New("PLUGIN_DIRECTORY_FAILED")
	}
	service := pluginServiceName(in.Instance)
	if in.Action == "upgrade_plugin" {
		return remoteRun(ctx, client, "docker service update --detach=false --replicas 1 --update-failure-action pause --image "+shellQuote(in.Manifest.Image)+" "+shellQuote(service))
	}
	// 安装重试先核验服务归属，避免再次创建或接管无关服务。
	if exists, lookupErr := remotePluginServiceExists(ctx, client, service); lookupErr != nil {
		return lookupErr
	} else if exists {
		return assertPluginOwnership(ctx, client, in)
	}
	args := []string{"docker", "service", "create", "--detach=true", "--name", service, "--replicas", "1", "--constraint", "node.id==" + status.NodeID, "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--mount", "type=bind,source=" + root + "/rpc,target=/run/iquops", "--mount", "type=bind,source=" + root + "/data,target=/var/lib/iquops-plugin", "--mount", "type=bind,source=" + root + "/host-rpc,target=/run/iquops-host,readonly", "--env", "IQUOPS_HOST_SOCKET=/run/iquops-host/host.sock", "--env", "IQUOPS_PLUGIN_INSTANCE=" + stringValue(in.Instance["id"]), "--env", "IQUOPS_PLUGIN_ID=" + in.Manifest.ID, "--env", "IQUOPS_PLUGIN_SOCKET=/run/iquops/plugin.sock", "--env", "IQUOPS_PLUGIN_DATA=/var/lib/iquops-plugin", "--label", "iquops.owner=iquops", "--label", "iquops.plugin-instance=" + stringValue(in.Instance["id"]), "--label", "iquops.plugin-id=" + in.Manifest.ID, in.Manifest.Image}
	if err = remoteRun(ctx, client, shellQuotedArguments(args)); err != nil {
		return errors.New("PLUGIN_SERVICE_CREATE_FAILED")
	}
	return nil
}

func waitPluginHandshake(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	for {
		value, err := pluginRPC(ctx, client, in, "plugin.handshake", domain.Object{"protocolVersion": plugins.ProtocolVersion})
		if err == nil && numberValue(value["protocolVersion"]) == plugins.ProtocolVersion && value["id"] == in.Manifest.ID && value["version"] == in.Manifest.Version {
			return nil
		}
		select {
		case <-ctx.Done():
			return errors.New("PLUGIN_HANDSHAKE_FAILED")
		case <-time.After(time.Second):
		}
	}
}

func pluginRPC(ctx context.Context, client *ssh.Client, in PluginExecutionInput, method string, params domain.Object) (domain.Object, error) {
	requestID := in.OperationID + ":" + method
	request, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": requestID, "method": method, "params": params})
	command := "curl --fail --silent --show-error --max-time 10 --unix-socket " + shellQuote(pluginRemoteRoot(in.Instance)+"/rpc/plugin.sock") + " -H 'Content-Type: application/json' --data-binary @- http://localhost/rpc"
	out, err := remoteOutputWithInput(ctx, client, command, request)
	if err != nil {
		return nil, errors.New("PLUGIN_RPC_UNAVAILABLE")
	}
	if len(out) > 1<<20 {
		return nil, errors.New("PLUGIN_RPC_RESPONSE_TOO_LARGE")
	}
	var response struct {
		JSONRPC string        `json:"jsonrpc"`
		ID      string        `json:"id"`
		Result  domain.Object `json:"result"`
		Error   *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal([]byte(out), &response) != nil || response.JSONRPC != "2.0" || response.ID != requestID {
		return nil, errors.New("PLUGIN_RPC_RESPONSE_INVALID")
	}
	if response.Error != nil {
		if adapterCapability(in.Manifest, true) == "certificate-http01" && safeCertificatePluginError(response.Error.Message) {
			return nil, errors.New(response.Error.Message)
		}
		return nil, fmt.Errorf("PLUGIN_RPC_FAILED: %d", response.Error.Code)
	}
	if response.Result == nil {
		return nil, errors.New("PLUGIN_RPC_RESPONSE_INVALID")
	}
	return response.Result, nil
}

func assertPluginOwnership(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	if builtinContainer(in.Manifest.ID) {
		return assertContainerOwnership(ctx, client, in, pluginServiceName(in.Instance))
	}
	return assertPluginServiceOwnership(ctx, client, in, pluginServiceName(in.Instance))
}
func assertPluginServiceOwnership(ctx context.Context, client *ssh.Client, in PluginExecutionInput, service string) error {
	output, err := remoteOutput(ctx, client, "docker service inspect --format '{{json .Spec.Labels}}' "+shellQuote(service))
	var labels map[string]string
	if err != nil || json.Unmarshal([]byte(output), &labels) != nil || labels["iquops.owner"] != "iquops" || labels["iquops.plugin-instance"] != stringValue(in.Instance["id"]) || labels["iquops.plugin-id"] != in.Manifest.ID {
		return errors.New("PLUGIN_SERVICE_OWNERSHIP_MISMATCH")
	}
	return nil
}
func remotePluginServiceExists(ctx context.Context, client *ssh.Client, service string) (bool, error) {
	output, err := remoteOutput(ctx, client, "docker service ls --filter "+shellQuote("name="+service)+" --format '{{.Name}}'")
	if err != nil {
		return false, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
	}
	for _, name := range strings.Split(strings.TrimSpace(output), "\n") {
		if name == service {
			return true, nil
		}
	}
	return false, nil
}

func remotePluginReplicas(ctx context.Context, client *ssh.Client, service string) (int, error) {
	output, err := remoteOutput(ctx, client, "docker service inspect --format '{{.Spec.Mode.Replicated.Replicas}}' "+shellQuote(service))
	if err != nil {
		return 0, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
	}
	replicas, err := strconv.Atoi(strings.TrimSpace(output))
	if err != nil || replicas < 0 {
		return 0, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
	}
	return replicas, nil
}
