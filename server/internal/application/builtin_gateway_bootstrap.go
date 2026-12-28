package application

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 网关插件安装包含缺失入口的首次初始化；已有入口始终只读接管。
func (e *BuiltinPluginExecutor) gatewayForPlugin(ctx context.Context, client *ssh.Client, in PluginExecutionInput) (domain.Object, error) {
	input := withTraefikLogStep(TraefikRuntimeExecutionInput{
		Service: e.Config.TraefikService, Image: e.Config.TraefikImage,
		ImagePullCandidates: e.Config.TraefikImagePullCandidates, Network: gatewayBridge,
		HTTPPort: e.Config.TraefikHTTPPort, HTTPSPort: e.Config.TraefikHTTPSPort,
		CertResolver: e.Config.TraefikCertResolver, InitializeOnly: true,
	})
	input.HTTPPort = traefikExternalPort(in.Server, "http", input.HTTPPort, input.HTTPSPort)
	input.HTTPSPort = traefikExternalPort(in.Server, "https", input.HTTPPort, input.HTTPSPort)
	exists, err := remoteContainerExists(ctx, client, input.Service)
	if err != nil {
		return nil, err
	}
	if !exists {
		if in.Action != "install_plugin" && !(in.Action == "configure_plugin" && in.Config["driver"] == "traefik") {
			return nil, errors.New("GATEWAY_ADOPTION_REQUIRES_EXISTING_TRAEFIK")
		}
		if _, err := remoteOutput(ctx, client, traefikInstallScript(input)); err != nil {
			return nil, errors.New(stableTraefikExecutionError(err, "REMOTE_TRAEFIK_INSTALL_FAILED"))
		}
	}
	// 必须回读实际服务；命令成功、缓存指标或已保存实例都不能替代核验。
	gateway, err := inspectGatewayContainer(ctx, client, input.Service)
	if err != nil {
		return nil, errors.New("GATEWAY_ADOPTION_REQUIRES_EXISTING_TRAEFIK")
	}
	if err := validatePluginGateway(gateway, input); err != nil {
		return nil, err
	}
	return gateway, nil
}

func remoteContainerExists(ctx context.Context, client sshSessionClient, name string) (bool, error) {
	names, err := remoteOutput(ctx, client, "docker container ls -a --format '{{.Names}}'")
	if err != nil {
		return false, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
	}
	return slices.Contains(nonEmptyLines(names), name), nil
}

func inspectGatewayContainer(ctx context.Context, client sshSessionClient, name string) (domain.Object, error) {
	output, err := remoteOutput(ctx, client, "docker container inspect "+shellQuote(name))
	var items []domain.Object
	if err != nil || json.Unmarshal([]byte(output), &items) != nil || len(items) != 1 {
		return nil, errors.New("CERTIFICATE_TRAEFIK_INSPECT_INVALID")
	}
	return items[0], nil
}

func validatePluginGateway(gateway domain.Object, input TraefikRuntimeExecutionInput) error {
	maintenance := errors.New("GATEWAY_ADOPTION_MAINTENANCE_REQUIRED")
	config := objectMapFromAny(gateway["Config"])
	labels := objectMapFromAny(config["Labels"])
	if labels["iquops.owner"] != "iquops" || labels["iquops.component"] != "traefik_gateway" ||
		strings.TrimPrefix(stringValue(gateway["Name"]), "/") != input.Service || objectMapFromAny(gateway["State"])["Running"] != true {
		return maintenance
	}
	args := objectStringSlice(config["Cmd"])
	for _, required := range []string{"--providers.file.directory=" + traefikRemoteRoot + "/dynamic", "--providers.file.watch=true", "--entrypoints.web.address=:80", "--entrypoints.websecure.address=:443"} {
		if !slices.Contains(args, required) {
			return maintenance
		}
	}
	dynamic, certificates := false, false
	for _, mount := range objectSlice(gateway["Mounts"]) {
		if mount["Type"] != "bind" {
			continue
		}
		if mount["Source"] == traefikRemoteRoot+"/dynamic" && mount["Destination"] == mount["Source"] {
			dynamic = true
		}
		if mount["Source"] == traefikRemoteRoot+"/certificates" && mount["Destination"] == "/certificates" {
			certificates = true
		}
	}
	settings := objectMapFromAny(gateway["NetworkSettings"])
	if !dynamic || !certificates || objectMapFromAny(settings["Networks"])[gatewayBridge] == nil {
		return maintenance
	}
	ports := objectMapFromAny(settings["Ports"])
	for target, published := range map[string]int{"80/tcp": input.HTTPPort, "443/tcp": input.HTTPSPort} {
		if published < 1 || published > 65535 || !slices.ContainsFunc(objectSlice(ports[target]), func(port domain.Object) bool { return port["HostPort"] == strconv.Itoa(published) }) {
			return maintenance
		}
	}
	return nil
}

// 后续入口消费者使用服务器事实；安装完成必须刷新真实探针，不能直接置为就绪。
func (r *Runtime) verifyInstalledPluginGateway(ctx context.Context, task domain.Task) error {
	if r.ServerRuntimeExecutor == nil {
		return errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	input, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		return err
	}
	probe, err := r.refreshServerRuntimeAfterAction(ctx, input)
	if err != nil {
		return err
	}
	if objectMapFromAny(probe["metrics"])["traefik"] != true {
		return errors.New("TRAEFIK_POST_INSTALL_PROBE_FAILED")
	}
	return nil
}
