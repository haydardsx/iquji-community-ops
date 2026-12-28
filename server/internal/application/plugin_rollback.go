package application

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 升级前停止旧实例并复制其私有数据，避免失败的新版本污染回退状态。
func snapshotPluginUpgrade(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	root := pluginRemoteRoot(in.Instance)
	if remoteRun(ctx, client, "test -d "+shellQuote(root+"/rollback-data")) == nil {
		source, err := remoteOutput(ctx, client, "cat "+shellQuote(root+"/rollback-source"))
		if err != nil {
			return errors.New("PLUGIN_SNAPSHOT_SOURCE_REQUIRED")
		}
		if strings.TrimSpace(source) == stringValue(in.Instance["packageId"]) {
			// Worker 可能在切换镜像后重启；此时 service 当前镜像不能作为旧版依据。
			image, imageErr := remoteOutput(ctx, client, "cat "+shellQuote(root+"/rollback-image"))
			image = strings.TrimSpace(image)
			if imageErr != nil || image == "" || strings.ContainsAny(image, "\r\n\x00 \t") {
				return errors.New("PLUGIN_ROLLBACK_IMAGE_REQUIRED")
			}
			in.Instance["previousImage"] = image
			if err = rollbackPluginUpgrade(ctx, client, in); err != nil {
				return err
			}
		} else {
			// 已完成升级留下的旧快照不能覆盖当前版本的数据。
			if err = remoteRun(ctx, client, "rm -rf -- "+shellQuote(root+"/rollback-data")); err != nil {
				return errors.New("PLUGIN_SNAPSHOT_CLEANUP_FAILED")
			}
		}
	}
	if err := writeRemoteFile(ctx, client, root+"/rollback-source", stringValue(in.Instance["packageId"])); err != nil {
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	image := stringValue(in.Instance["previousImage"])
	if image == "" || strings.ContainsAny(image, "\r\n\x00 \t") {
		return errors.New("PLUGIN_ROLLBACK_IMAGE_REQUIRED")
	}
	if err := writeRemoteFile(ctx, client, root+"/rollback-image", image); err != nil {
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	if err := remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(pluginServiceName(in.Instance)+"=0")); err != nil {
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	if err := remoteRun(ctx, client, pluginSnapshotCommand(root)); err != nil {
		_ = remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(pluginServiceName(in.Instance)+"=1"))
		return errors.New("PLUGIN_SNAPSHOT_FAILED")
	}
	return nil
}

func rollbackPluginUpgrade(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
	defer cancel()
	root, service := pluginRemoteRoot(in.Instance), pluginServiceName(in.Instance)
	// image 取自已确认旧包，不能使用 Swarm 的 PreviousSpec：它可能只记录 scale 操作。
	oldImage := stringValue(in.Instance["previousImage"])
	if oldImage == "" {
		return errors.New("PLUGIN_ROLLBACK_IMAGE_REQUIRED")
	}
	if err := remoteRun(rollbackCtx, client, "docker service scale --detach=false "+shellQuote(service+"=0")); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	if err := remoteRun(rollbackCtx, client, pluginRestoreCommand(root, safeName(domain.NewID("snapshot")))); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	if !in.builtin {
		if err := writePluginHostPolicy(rollbackCtx, client, in, in.PreviousHostPolicy); err != nil {
			return errors.New("PLUGIN_ROLLBACK_FAILED")
		}
	}
	if err := remoteRun(rollbackCtx, client, "docker service update --detach=false --image "+shellQuote(oldImage)+" --replicas 1 "+shellQuote(service)); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	previous := in
	previous.Manifest.Version = stringValue(in.Instance["version"])
	previous.Config = objectMapFromAny(in.Instance["config"])
	previous.Permissions = objectStringSlice(in.Instance["permissions"])
	if err := waitPluginHandshake(rollbackCtx, client, previous); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	if _, err := pluginRPC(rollbackCtx, client, previous, "plugin.configure", domain.Object{"config": previous.Config, "permissions": previous.Permissions}); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	if _, err := pluginRPC(rollbackCtx, client, previous, "plugin.start", domain.Object{}); err != nil {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	health, err := pluginRPC(rollbackCtx, client, previous, "plugin.health", domain.Object{})
	if err != nil || health["status"] != "healthy" {
		return errors.New("PLUGIN_ROLLBACK_FAILED")
	}
	return nil
}

// 任一步骤失败必须保留失败退出码，不能被后续可选宿主目录操作覆盖。
func pluginSnapshotCommand(root string) string {
	return "set -e\ntest ! -e " + shellQuote(root+"/rollback-data") + "\nrm -rf -- " + shellQuote(root+"/rollback-stage") + "\ncp -a " + shellQuote(root+"/data") + " " + shellQuote(root+"/rollback-stage") + "\nmv " + shellQuote(root+"/rollback-stage") + " " + shellQuote(root+"/rollback-data") +
		"\nif test -d " + shellQuote(root+"/host-data") + "; then cp -a " + shellQuote(root+"/host-data") + " " + shellQuote(root+"/rollback-data/.iquops-host-data") + "; fi"
}

func pluginRestoreCommand(root, snapshot string) string {
	return "set -e\ntest -d " + shellQuote(root+"/rollback-data") + "\nmv " + shellQuote(root+"/data") + " " + shellQuote(root+"/failed-data-"+snapshot) + "\nmv " + shellQuote(root+"/rollback-data") + " " + shellQuote(root+"/data") +
		"\nif test -d " + shellQuote(root+"/data/.iquops-host-data") + "; then find " + shellQuote(root+"/host-data") + " -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +; cp -a " + shellQuote(root+"/data/.iquops-host-data/.") + " " + shellQuote(root+"/host-data") + "; rm -rf -- " + shellQuote(root+"/data/.iquops-host-data") + "; fi"
}

func pluginPreservesStopped(in PluginExecutionInput) bool {
	return (in.Instance["status"] == "stopped" || pluginRequiresApproval(in.Instance)) && (in.Action == "configure_plugin" || in.Action == "upgrade_plugin")
}
func keepPluginStopped(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	_, _ = pluginRPC(ctx, client, in, "plugin.stop", domain.Object{})
	if err := remoteRun(ctx, client, "docker service scale --detach=false "+shellQuote(pluginServiceName(in.Instance)+"=0")); err != nil {
		return errors.New("PLUGIN_STOP_FAILED")
	}
	return nil
}
