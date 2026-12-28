package application

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

const (
	traefikRemoteRoot    = "/opt/iquops/traefik"
	gatewayBridge        = "iquops-gateway"
	certificateSocketDir = traefikRemoteRoot + "/certificate-rpc"
	certificateSocket    = "/run/iquops-gateway/certificate.sock"
)

type RuntimeResourceExecutor interface {
	InstallTraefikGateway(ctx context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error)
	UninstallTraefikGateway(ctx context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error)
}

func managedTraefikResolver(name string) string {
	return firstNonEmptyString(strings.TrimSpace(name), platform.DefaultTraefikCertResolver)
}

type TraefikRuntimeExecutionInput struct {
	CertResolver        string
	Server              domain.Object
	SSHKey              string
	Service             string
	Image               string
	ImagePullCandidates []string
	Network             string
	HTTPPort            int
	HTTPSPort           int
	AdvertiseAddr       string
	InitializeOnly      bool
	LogStep             func(source string, phase string, level string, message string)
}

type SystemRuntimeResourceExecutor struct{}

func NewSystemRuntimeResourceExecutor() *SystemRuntimeResourceExecutor {
	return &SystemRuntimeResourceExecutor{}
}

func (e *SystemRuntimeResourceExecutor) InstallTraefikGateway(ctx context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error) {
	// 兼容执行器也只能初始化缺失入口，不能恢复删除后重建的旧语义。
	input.InitializeOnly = true
	input = withTraefikLogStep(input)
	client, err := sshClient(ctx, input.Server, input.SSHKey)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = client.Close()
	}()
	input.LogStep("docker", "install-traefik", "info", "正在创建 Traefik 网关容器 "+input.Service)
	if _, err := remoteOutput(ctx, client, traefikInstallScript(input)); err != nil {
		return nil, errors.New(stableTraefikExecutionError(err, "REMOTE_TRAEFIK_INSTALL_FAILED"))
	}
	return domain.Object{
		"metrics": domain.Object{
			"ssh":                        true,
			"traefik":                    true,
			"traefikStatus":              "running",
			"traefikService":             input.Service,
			"traefikImage":               input.Image,
			"traefikImagePullCandidates": input.ImagePullCandidates,
			"traefikHttpPort":            input.HTTPPort,
			"traefikHttpsPort":           input.HTTPSPort,
			"traefikDataRoot":            traefikRemoteRoot,
			"traefikNetwork":             input.Network,
		},
		"checks": []domain.Object{
			serverRuntimeCheck("ssh", serverRuntimeCheckSuccess, "SSH reachable"),
			serverRuntimeCheck("traefik", serverRuntimeCheckSuccess, "Traefik "+input.Image+" deployed"),
		},
	}, nil
}

func (e *SystemRuntimeResourceExecutor) UninstallTraefikGateway(ctx context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error) {
	return nil, errors.New("GATEWAY_DRIVER_LIFECYCLE_REQUIRED")
}

// 独立桥接网络只服务同一台机器上的网关和 HTTP-01 应答器。
func gatewayBridgeScript() string {
	network := shellQuote(gatewayBridge)
	return strings.Join([]string{
		"if ! docker network inspect " + network + " >/dev/null 2>&1; then docker network create --driver bridge --label iquops.owner=iquops " + network + " >/dev/null || docker network inspect " + network + " >/dev/null; fi",
		"network_spec=$(docker network inspect " + network + " --format '{{.Driver}}|{{.Scope}}|{{index .Labels \"iquops.owner\"}}')",
		"test \"$network_spec\" = 'bridge|local|iquops' || { printf 'TRAEFIK_NETWORK_INVALID\\n'; exit 5; }",
	}, "\n")
}

func traefikInstallScript(input TraefikRuntimeExecutionInput) string {
	input = withTraefikLogStep(input)
	service := shellQuote(input.Service)
	network := shellQuote(input.Network)
	image := shellQuote(input.Image)
	candidates := shellQuotedWords(input.ImagePullCandidates)
	pullFailureMessage := shellQuote("Unable to pull Traefik image from candidates: " + strings.Join(input.ImagePullCandidates, ", "))
	// 无论调用来源都只初始化缺失入口；在写文件前和创建前分别复核并发状态。
	guard := strings.Join([]string{
		"gateway_containers=$(docker container ls -a --format '{{.Names}}')",
		"if printf '%s\\n' \"$gateway_containers\" | grep -Fqx -- \"$service_name\"; then printf 'GATEWAY_ADOPTION_MAINTENANCE_REQUIRED\\n'; exit 7; fi",
	}, "\n")
	return strings.Join([]string{
		"set -e",
		"service_name=" + service,
		guard,
		"install -d -m 0700 " + shellQuote(traefikRemoteRoot+"/dynamic") + " " + shellQuote(traefikRemoteRoot+"/certificates"),
		gatewayBridgeScript(),
		"resolved_image=''",
		"if docker image inspect " + image + " >/dev/null 2>&1; then resolved_image=" + image + "; fi",
		"pull_traefik_image() {",
		"  candidate=\"$1\"",
		"  attempt=1",
		"  while [ \"$attempt\" -le 2 ]; do",
		"    printf 'Pulling Traefik image %s (attempt %s/2)\\n' \"$candidate\" \"$attempt\"",
		"    if command -v timeout >/dev/null 2>&1; then timeout 90 docker pull \"$candidate\" && return 0; else docker pull \"$candidate\" && return 0; fi",
		"    attempt=$((attempt + 1))",
		"    sleep 3",
		"  done",
		"  return 1",
		"}",
		"if [ -z \"$resolved_image\" ]; then",
		"  for candidate in " + candidates + "; do",
		"    if pull_traefik_image \"$candidate\"; then resolved_image=\"$candidate\"; break; fi",
		"  done",
		"fi",
		"if [ -z \"$resolved_image\" ]; then printf '%s\\n' " + pullFailureMessage + "; exit 1; fi",
		"if [ \"$resolved_image\" != " + image + " ]; then docker tag \"$resolved_image\" " + image + "; fi",
		guard,
		"docker container run -d --name " + service +
			" --restart unless-stopped --network " + network +
			" --publish " + shellQuote(strconv.Itoa(input.HTTPPort)+":80/tcp") +
			" --publish " + shellQuote(strconv.Itoa(input.HTTPSPort)+":443/tcp") +
			" --label " + shellQuote("iquops.owner=iquops") +
			" --label " + shellQuote("iquops.component=traefik_gateway") +
			" --label " + shellQuote("iquops.lifecycle=managed") +
			" --mount " + shellQuote("type=bind,source="+traefikRemoteRoot+"/dynamic,target="+traefikRemoteRoot+"/dynamic,readonly") +
			" --mount " + shellQuote("type=bind,source="+traefikRemoteRoot+"/certificates,target=/certificates,readonly") +
			" " + image +
			" --providers.file.directory=" + traefikRemoteRoot + "/dynamic" +
			" --providers.file.watch=true" +
			" --entrypoints.web.address=:80" +
			" --entrypoints.websecure.address=:443",
		"test \"$(docker container inspect --format '{{.State.Running}}' " + service + ")\" = true",
		"printf 'deployed'",
	}, "\n")
}

func stableTraefikExecutionError(err error, fallback string) string {
	if err == nil {
		return fallback
	}
	for _, code := range []string{
		"TRAEFIK_NETWORK_INVALID",
		"GATEWAY_ADOPTION_MAINTENANCE_REQUIRED",
	} {
		if strings.Contains(err.Error(), code) {
			return code
		}
	}
	return fallback
}

func shellQuotedWords(values []string) string {
	quoted := make([]string, 0, len(values))
	seen := map[string]struct{}{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		quoted = append(quoted, shellQuote(value))
	}
	return strings.Join(quoted, " ")
}

func withTraefikLogStep(input TraefikRuntimeExecutionInput) TraefikRuntimeExecutionInput {
	if input.LogStep == nil {
		input.LogStep = func(string, string, string, string) {}
	}
	if input.Service == "" {
		input.Service = "iquops-traefik"
	}
	if input.Image == "" {
		input.Image = "traefik:v3.7"
	}
	if len(input.ImagePullCandidates) == 0 {
		input.ImagePullCandidates = []string{input.Image}
	}
	input.Network = gatewayBridge
	if input.HTTPPort <= 0 {
		input.HTTPPort = 80
	}
	if input.HTTPSPort <= 0 {
		input.HTTPSPort = 443
	}
	return input
}
