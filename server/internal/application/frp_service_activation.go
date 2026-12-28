package application

import (
	"context"
	"errors"

	"golang.org/x/crypto/ssh"
)

func activateManagedFrps(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput) error {
	container, err := inspectManagedFrpsContainer(ctx, client, stringValue(input.Server["id"]))
	if err != nil {
		return frpStartNotActivatedError{err}
	}
	return activateManagedFrpsContainer(ctx, client, input, container)
}

func activateManagedFrpsContainer(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput, container managedFrpsContainer) error {
	if !container.installed() {
		return frpStartNotActivatedError{errors.New("FRPS_NOT_INSTALLED")}
	}
	if container.RunID != "" && container.RunID != input.Run.ID || container.State == "running" && container.RunID != input.Run.ID {
		return frpStartNotActivatedError{errors.New("FRPS_ALREADY_IN_USE")}
	}
	if container.RunID == input.Run.ID && container.State == "running" {
		if container.TunnelID != input.Run.TunnelID {
			return errors.New("FRPS_CONTAINER_OWNERSHIP_MISMATCH")
		}
		return syncFRPGateway(ctx, client, input, true)
	}
	if input.Run.RemoteDir != frpTunnelRemoteDir(input.Run.ID) {
		return frpStartNotActivatedError{errors.New("FRP_REMOTE_DIR_REQUIRED")}
	}
	if err := writeRemoteFile(ctx, client, input.Run.RemoteDir+"/frps.toml", frpsConfig(input)); err != nil {
		return frpStartNotActivatedError{errors.New("FRPS_CONFIG_WRITE_FAILED")}
	}
	if err := writeRemoteFile(ctx, client, input.Run.RemoteDir+"/token", input.Token); err != nil {
		return errors.New("FRPS_TOKEN_WRITE_FAILED")
	}
	if err := remoteRun(ctx, client, frpsContainerRemoveCommand(container)); err != nil {
		return errors.New("FRPS_CONTAINER_REPLACE_FAILED")
	}
	input.LogStep("docker", "activate-frps", "info", "启动本次隧道的 FRPS 容器")
	if err := remoteRun(ctx, client, managedFrpsContainerRunCommand(input, container)); err != nil {
		return errors.New("FRPS_CONTAINER_ACTIVATION_FAILED")
	}
	active, err := inspectManagedFrpsContainer(ctx, client, stringValue(input.Server["id"]))
	if err != nil || active.State != "running" || active.RunID != input.Run.ID || active.TunnelID != input.Run.TunnelID {
		return errors.New("FRPS_CONTAINER_NOT_READY")
	}
	return syncFRPGateway(ctx, client, input, true)
}

func parkRemoteFrps(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput) error {
	container, err := inspectManagedFrpsContainer(ctx, client, stringValue(input.Server["id"]))
	if err != nil {
		return err
	}
	if !container.installed() {
		return errors.New("FRPS_NOT_INSTALLED")
	}
	if container.RunID != "" && (container.RunID != input.Run.ID || container.TunnelID != input.Run.TunnelID) {
		return errors.New("FRPS_CONTAINER_OWNERSHIP_MISMATCH")
	}
	if err := removeFRPGateway(ctx, client, input); err != nil {
		return err
	}
	if container.RunID == input.Run.ID {
		if err := remoteRun(ctx, client, frpsContainerRemoveCommand(container)); err != nil {
			return errors.New("FRPS_CONTAINER_DEACTIVATION_FAILED")
		}
		if _, err := createManagedFrpsContainer(ctx, client, stringValue(input.Server["id"]), container.Image); err != nil {
			return err
		}
	}
	if input.Run.RemoteDir == frpTunnelRemoteDir(input.Run.ID) {
		if err := remoteRun(ctx, client, "rm -f -- "+shellQuote(input.Run.RemoteDir+"/token")); err != nil {
			return errors.New("FRPS_TOKEN_REVOCATION_FAILED")
		}
	}
	return nil
}
