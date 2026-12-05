package application

import (
	"context"
	"errors"
	"path"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 网关插件安装包含缺失入口的首次初始化；已有入口始终只读接管。
func (e *BuiltinPluginExecutor) gatewayForPlugin(ctx context.Context, client *ssh.Client, in PluginExecutionInput, nodeID string) (domain.Object, error) {
	input := withTraefikLogStep(TraefikRuntimeExecutionInput{
		Service: e.Config.TraefikService, Image: e.Config.TraefikImage,
		ImagePullCandidates: e.Config.TraefikImagePullCandidates, Network: e.Config.SwarmNetwork,
		HTTPPort: e.Config.TraefikHTTPPort, HTTPSPort: e.Config.TraefikHTTPSPort,
		CertResolver: e.Config.TraefikCertResolver, InitializeOnly: true,
	})
	input.HTTPPort = traefikExternalPort(in.Server, "http", input.HTTPPort, input.HTTPSPort)
	input.HTTPSPort = traefikExternalPort(in.Server, "https", input.HTTPPort, input.HTTPSPort)
	exists, err := remotePluginServiceExists(ctx, client, input.Service)
	if err != nil {
		return nil, err
	}
	if !exists {
		if in.Action != "install_plugin" && !(in.Action == "configure_plugin" && in.Config["driver"] == "traefik") {
			return nil, errors.New("GATEWAY_ADOPTION_REQUIRES_EXISTING_TRAEFIK")
		}
		containers, err := remoteOutput(ctx, client, "docker container ls -a --format '{{.Names}}'")
		if err != nil {
			return nil, errors.New("PLUGIN_SERVICE_QUERY_FAILED")
		}
		if slices.Contains(strings.Split(strings.TrimSpace(containers), "\n"), input.Service) {
			return nil, errors.New("GATEWAY_ADOPTION_MAINTENANCE_REQUIRED")
		}
		if _, err := remoteOutput(ctx, client, traefikInstallScript(input)); err != nil {
			return nil, errors.New(stableTraefikExecutionError(err, "REMOTE_TRAEFIK_INSTALL_FAILED"))
		}
	}
	// 必须回读实际服务；命令成功、缓存指标或已保存实例都不能替代核验。
	gateway, err := inspectCertificateTraefik(ctx, client, input.Service)
	if err != nil {
		return nil, errors.New("GATEWAY_ADOPTION_REQUIRES_EXISTING_TRAEFIK")
	}
	if err := validatePluginGateway(gateway, input, nodeID); err != nil {
		return nil, err
	}
	return gateway, nil
}

func validatePluginGateway(gateway domain.Object, input TraefikRuntimeExecutionInput, nodeID string) error {
	maintenance := errors.New("GATEWAY_ADOPTION_MAINTENANCE_REQUIRED")
	spec := objectMapFromAny(gateway["Spec"])
	labels := objectMapFromAny(spec["Labels"])
	if labels["iquops.owner"] != "iquops" || labels["iquops.component"] != "traefik_gateway" || spec["Name"] != input.Service {
		return maintenance
	}
	task := objectMapFromAny(spec["TaskTemplate"])
	if nodeID == "" || !slices.Contains(objectStringSlice(objectMapFromAny(task["Placement"])["Constraints"]), "node.id=="+nodeID) {
		return maintenance
	}
	if numberValue(objectMapFromAny(objectMapFromAny(spec["Mode"])["Replicated"])["Replicas"]) != 1 {
		return maintenance
	}
	container := objectMapFromAny(task["ContainerSpec"])
	args := objectStringSlice(container["Args"])
	for _, required := range []string{"--providers.file.directory=" + traefikRemoteRoot + "/dynamic", "--providers.file.watch=true", "--entrypoints.web.address=:80", "--entrypoints.websecure.address=:443"} {
		if !slices.Contains(args, required) {
			return maintenance
		}
	}
	dynamic, certificates := false, false
	for _, mount := range objectSlice(container["Mounts"]) {
		if mount["Type"] != "bind" {
			continue
		}
		source, target := stringValue(mount["Source"]), stringValue(mount["Target"])
		if source == traefikRemoteRoot+"/dynamic" && target == source {
			dynamic = true
		}
		if source == traefikRemoteRoot+"/certificates" && path.IsAbs(target) && path.Clean(target) == target && !strings.ContainsAny(target, "\r\n\x00,") {
			certificates = true
		}
	}
	if !dynamic || !certificates {
		return maintenance
	}
	for target, published := range map[int]int{80: input.HTTPPort, 443: input.HTTPSPort} {
		found := false
		for _, port := range objectSlice(objectMapFromAny(spec["EndpointSpec"])["Ports"]) {
			if numberValue(port["TargetPort"]) == target && numberValue(port["PublishedPort"]) == published && port["PublishMode"] == "host" && port["Protocol"] == "tcp" {
				found = true
			}
		}
		if !found || published < 1 || published > 65535 {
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
