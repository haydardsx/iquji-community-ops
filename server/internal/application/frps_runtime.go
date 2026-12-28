package application

import (
	"context"
	"errors"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

const managedFrpsImagePrefix = "iquops/frps:node-"

var frpsResourceIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

func applyRemoteFrpsProbe(ctx context.Context, client sshSessionClient, result domain.Object) {
	metrics := objectMapFromAny(result["metrics"])
	if metrics["docker"] == true {
		applyRemoteManagedFrpsContainerProbe(ctx, client, result, stringValue(result["serverId"]))
	}
	if metrics["frpsPresent"] != true && externalFrpsPresent(ctx, client) {
		setMetric(result, "frpsPresent", true)
		setMetric(result, "frpsExternal", true)
	}
	if metrics["frpsStatus"] == "unknown" {
		appendServerRuntimeCheck(result, "frps", serverRuntimeCheckSkipped, "FRPS_DOCKER_REQUIRED")
	}
}

func applyRemoteManagedFrpsContainerProbe(ctx context.Context, client sshSessionClient, result domain.Object, serverID string) {
	container, err := inspectManagedFrpsContainer(ctx, client, serverID)
	if err == nil && container.installed() {
		status := "installed"
		if container.State == "running" {
			status = "running"
		}
		setMetric(result, "frpsPresent", true)
		setMetric(result, "frpsManagedPresent", true)
		setMetric(result, "frps", true)
		setMetric(result, "frpsStatus", status)
		setMetric(result, "frpsContainer", container.Name)
		setMetric(result, "frpsImage", container.Image)
		appendServerRuntimeCheck(result, "frps", serverRuntimeCheckSuccess, "FRPS 已安装")
		return
	}
	if err != nil {
		setMetric(result, "frpsStatus", "unavailable")
		setMetric(result, "frpsProbeError", stableErrorCode(err, "FRPS_CONTAINER_PROBE_FAILED"))
		appendServerRuntimeCheck(result, "frps", serverRuntimeCheckWarning, "FRPS_CONTAINER_PROBE_FAILED")
		return
	}
	setMetric(result, "frpsStatus", "missing")
	appendServerRuntimeCheck(result, "frps", serverRuntimeCheckSkipped, "FRPS_NOT_INSTALLED")
}

func externalFrpsPresent(ctx context.Context, client sshSessionClient) bool {
	const command = `if command -v frps >/dev/null 2>&1 || pgrep -x frps >/dev/null 2>&1; then printf present; elif command -v systemctl >/dev/null 2>&1; then case "$(systemctl show -p LoadState --value frps.service 2>/dev/null)" in loaded|masked) printf present;; esac; fi`
	output, err := remoteOutput(ctx, client, command)
	return err == nil && output == "present"
}

type FrpsRuntimeExecutor interface {
	InstallFrps(ctx context.Context, input ServerRuntimeExecutionInput, binaryPath, image string) error
	UninstallFrps(ctx context.Context, input ServerRuntimeExecutionInput) error
}

func (e *SystemServerRuntimeExecutor) InstallFrps(ctx context.Context, input ServerRuntimeExecutionInput, binaryPath, image string) error {
	input = withServerRuntimeLogStep(input)
	client, err := sshClient(ctx, input.Server, input.SSHKey)
	if err != nil {
		return err
	}
	defer func() { _ = client.Close() }()
	serverID := stringValue(input.Server["id"])
	if !frpsResourceIDPattern.MatchString(serverID) {
		return errors.New("FRPS_SERVER_ID_INVALID")
	}
	if _, err := remoteOutput(ctx, client, "docker version --format '{{.Server.Version}}'"); err != nil {
		return errors.New("FRPS_DOCKER_REQUIRED")
	}
	current, err := inspectManagedFrpsContainer(ctx, client, serverID)
	if err != nil {
		return err
	}
	if current.installed() {
		return nil
	}
	input.LogStep("docker", "prepare-frps-image", "info", "准备 FRPS 镜像")
	if strings.TrimSpace(binaryPath) != "" {
		image = managedFrpsImagePrefix + serverID
		if err := buildManagedFrpsImage(ctx, client, serverID, binaryPath, image); err != nil {
			return err
		}
	} else {
		image = strings.TrimSpace(image)
		if image == "" {
			return errors.New("FRPS_IMAGE_REQUIRED")
		}
		registry, _, hasRepository := strings.Cut(image, "/")
		if !hasRepository || (!strings.ContainsAny(registry, ".:") && registry != "localhost") || registry == "docker.io" {
			if err := ensureDockerRegistryMirror(ctx, client, input.Server, input.LogStep); err != nil {
				return err
			}
		}
		if err := remoteRun(ctx, client, "docker pull "+shellQuote(image)); err != nil {
			return errors.New("FRPS_IMAGE_PULL_FAILED")
		}
	}
	input.LogStep("docker", "install-frps", "info", "创建待机的受管 FRPS 容器")
	_, err = createManagedFrpsContainer(ctx, client, serverID, image)
	return err
}

func buildManagedFrpsImage(ctx context.Context, client *ssh.Client, nodeID, binaryPath, image string) error {
	path, err := frpsBinaryForRemote(ctx, client, binaryPath)
	if err != nil {
		return errors.New(stableErrorCode(err, "FRPS_BINARY_NOT_FOUND"))
	}
	binary, err := os.ReadFile(path)
	if err != nil {
		return errors.New("FRPS_BINARY_READ_FAILED")
	}
	buildDir := "/opt/iquops/frps/" + nodeID + "/build"
	if err := remoteRun(ctx, client, "install -d -m 700 "+shellQuote(buildDir)); err != nil {
		return errors.New("FRPS_IMAGE_BUILD_FAILED")
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = remoteRun(cleanup, client, "rm -rf "+shellQuote(buildDir))
	}()
	if err := writeRemoteFileBytes(ctx, client, buildDir+"/frps", binary); err != nil {
		return errors.New("FRPS_BINARY_UPLOAD_FAILED")
	}
	if err := writeRemoteFile(ctx, client, buildDir+"/Dockerfile", frpsDockerfile()); err != nil {
		return errors.New("FRPS_IMAGE_BUILD_FAILED")
	}
	if err := writeRemoteFile(ctx, client, buildDir+"/.dockerignore", frpsDockerignore()); err != nil {
		return errors.New("FRPS_IMAGE_BUILD_FAILED")
	}
	if err := remoteRun(ctx, client, "chmod 755 "+shellQuote(buildDir+"/frps")+" && docker build -t "+shellQuote(image)+" "+shellQuote(buildDir)); err != nil {
		return errors.New("FRPS_IMAGE_BUILD_FAILED")
	}
	return nil
}

func (e *SystemServerRuntimeExecutor) UninstallFrps(ctx context.Context, input ServerRuntimeExecutionInput) error {
	input = withServerRuntimeLogStep(input)
	client, err := sshClient(ctx, input.Server, input.SSHKey)
	if err != nil {
		return err
	}
	defer func() { _ = client.Close() }()
	serverID := stringValue(input.Server["id"])
	container, err := inspectManagedFrpsContainer(ctx, client, serverID)
	if err != nil {
		return err
	}
	if container.installed() {
		if err := frpsContainerIdleGuard(container); err != nil {
			return err
		}
	}
	if container.installed() {
		input.LogStep("docker", "uninstall-frps", "info", "卸载该服务器的受管 FRPS 容器")
		if err := remoteRun(ctx, client, frpsContainerRemoveCommand(container)); err != nil {
			return errors.New("FRPS_CONTAINER_REMOVE_FAILED")
		}
	}
	_ = remoteRun(ctx, client, "docker image rm "+shellQuote(managedFrpsImagePrefix+serverID)+" >/dev/null 2>&1 || true")
	return nil
}
