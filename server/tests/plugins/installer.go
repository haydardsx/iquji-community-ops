package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

func runInstaller() error {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Minute)
	defer cancel()
	refs, err := startFixtureRegistry(ctx)
	if err != nil {
		return err
	}
	fixture, server, key, err := startInstallerSSH(ctx)
	if err != nil {
		return err
	}
	defer fixture.listener.Close()
	root, err := os.MkdirTemp("", "plugin-worker-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(root)
	store, err := sqlite.Open(ctx, filepath.Join(root, "state.sqlite"), root)
	if err != nil {
		return err
	}
	defer store.Close()
	runtime := application.NewRuntime(platform.Config{StateDir: root, RepositoryRoot: "/fixture", WorkerID: "plugin-acceptance", WorkerConcurrency: 1}, store)
	if err = store.UpsertSecretMaterial(ctx, "acceptance-key", key); err != nil {
		return err
	}
	if err = store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = append(state.Servers, server)
		state.SecretAssets = append(state.SecretAssets, domain.Object{"id": "acceptance-key", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "acceptance-key"})
		return nil
	}); err != nil {
		return err
	}
	for _, version := range []string{"1.0.0", "1.1.0"} {
		archive, err := installerPackage(version, refs[version])
		if err != nil {
			return err
		}
		task, err := runtime.ImportPluginPackage(ctx, bytes.NewReader(archive))
		if err != nil {
			return err
		}
		if err = confirmWorker(ctx, runtime, task, false); err != nil {
			return err
		}
	}
	install, err := runtime.RequestPluginOperation(ctx, server["id"].(string), application.PluginOperationInput{Action: "install_plugin", PackageID: "example-echo@1.0.0", Permissions: []string{"echo"}})
	if err != nil {
		return err
	}
	id := install.Payload["instanceId"].(string)
	fixture.setInstance(id)
	if err = confirmWorker(ctx, runtime, install, false); err != nil {
		return err
	}
	if err = inspectInstalledService(id, 1, refs["1.0.0"]); err != nil {
		return err
	}
	operation := func(action string, permissions []string) error {
		input := application.PluginOperationInput{Action: action, InstanceID: id, Permissions: permissions, Config: domain.Object{}}
		if action == "invoke_plugin_action" {
			input.PluginAction = "echo"
			input.Arguments = domain.Object{"message": "完整 Worker SSH 验收"}
		}
		if action == "upgrade_plugin" {
			input.PackageID = "example-echo@1.1.0"
		}
		task, err := runtime.RequestPluginOperation(ctx, server["id"].(string), input)
		if err != nil {
			return err
		}
		return confirmWorker(ctx, runtime, task, action == "upgrade_plugin")
	}
	if err = operation("invoke_plugin_action", nil); err != nil {
		return err
	}
	if err = operation("configure_plugin", []string{}); err != nil {
		return err
	}
	if err = operation("invoke_plugin_action", nil); err == nil {
		return errors.New("撤权后仍可请求动作")
	}
	if err = operation("configure_plugin", []string{"echo"}); err != nil {
		return err
	}
	if err = operation("stop_plugin", nil); err != nil {
		return err
	}
	if err = inspectInstalledService(id, 0, refs["1.0.0"]); err != nil {
		return err
	}
	if err = operation("configure_plugin", []string{"echo"}); err != nil {
		return err
	}
	if err = inspectInstalledService(id, 0, refs["1.0.0"]); err != nil {
		return err
	}
	if err = operation("start_plugin", nil); err != nil {
		return err
	}
	if err = operation("upgrade_plugin", []string{"echo"}); err != nil {
		return err
	}
	if err = inspectInstalledService(id, 1, refs["1.0.0"]); err != nil {
		return err
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		return err
	}
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["packageId"] != "example-echo@1.0.0" || state.PluginInstances[0]["status"] != "running" {
		return fmt.Errorf("失败升级未保留旧版: %#v", state.PluginInstances)
	}
	if _, err = os.Stat(filepath.Join("/opt/iquops/plugins", id, "data", "corrupted-by-upgrade")); !os.IsNotExist(err) {
		return errors.New("失败升级污染数据未回退")
	}
	if err = operation("invoke_plugin_action", nil); err != nil {
		return err
	}
	if err = operation("uninstall_plugin", nil); err != nil {
		return err
	}
	state, err = store.LoadState(ctx)
	if err != nil {
		return err
	}
	if len(state.PluginInstances) != 0 {
		return errors.New("卸载实例未清理")
	}
	for _, name := range []string{"iquops-plugin-" + strings.ReplaceAll(id, "_", "-"), "iquops-plugin-" + strings.ReplaceAll(id, "_", "-") + "-host"} {
		if _, err = fixtureDocker("service", "inspect", name); err == nil {
			return errors.New("卸载未移除远端服务")
		}
	}
	raw, _ := json.Marshal(map[string]any{"confirmation": true, "workerSSHInstall": true, "digestImagePull": true, "configureRevocation": true, "stopStart": true, "stoppedConfigurePreserved": true, "failedUpgradeRollback": true, "rollbackDataRestored": true, "workerUninstall": true, "isolatedDockerDaemon": true})
	fmt.Println(string(raw))
	return nil
}
func confirmWorker(ctx context.Context, runtime *application.Runtime, task domain.Task, wantFailure bool) error {
	if task.Status != "pending_confirmation" {
		return fmt.Errorf("操作未经过确认: %s %s", task.Action, task.Status)
	}
	if _, err := runtime.ConfirmTask(ctx, task.ID); err != nil {
		return err
	}
	if _, err := runtime.RunWorkerOnce(ctx); err != nil {
		return err
	}
	state, err := runtime.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	for _, found := range state.Tasks {
		if found.ID == task.ID {
			expected := "succeeded"
			if wantFailure {
				expected = "failed"
			}
			if found.Status != expected {
				return fmt.Errorf("%s: want=%s got=%s instance=%#v", task.Action, expected, found.Status, state.PluginInstances)
			}
			fmt.Fprintln(os.Stderr, "已验证", task.Action, found.Status)
			return nil
		}
	}
	return errors.New("Worker 任务状态丢失")
}
func installerPackage(version, image string) ([]byte, error) {
	manifest := plugins.Manifest{ID: "example-echo", Name: "完整链路回声验收", Version: version, ProtocolVersion: 1, Image: image, Capabilities: []string{"echo"}, Permissions: []string{"echo"}, Dependencies: []plugins.Dependency{}, Reversible: true, ConfigSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`), Actions: []plugins.Action{{ID: "echo", Title: "回声", Permission: "echo", ControlID: "plugin.example-echo.echo", InputSchema: json.RawMessage(`{"type":"object","required":["message"],"properties":{"message":{"type":"string"}},"additionalProperties":false}`)}}}
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	file, err := writer.Create("manifest.json")
	if err != nil {
		return nil, err
	}
	if err = json.NewEncoder(file).Encode(manifest); err != nil {
		return nil, err
	}
	err = writer.Close()
	return archive.Bytes(), err
}

type failingUpgrade struct{}

func (failingUpgrade) Configure(context.Context, pluginsdk.Object, []string) error {
	if err := os.WriteFile(filepath.Join(os.Getenv("IQUOPS_PLUGIN_DATA"), "corrupted-by-upgrade"), []byte("invalid"), 0600); err != nil {
		return err
	}
	return errors.New("验收注入配置失败")
}
func (failingUpgrade) Start(context.Context) error { return nil }
func (failingUpgrade) Stop(context.Context) error  { return nil }
func (failingUpgrade) Health(context.Context) (pluginsdk.Object, error) {
	return pluginsdk.Object{"status": "unhealthy"}, nil
}
func (failingUpgrade) Invoke(context.Context, string, pluginsdk.Object) (pluginsdk.Object, error) {
	return nil, errors.New("故障版本")
}
func runFailingUpgrade() error {
	return (&pluginsdk.Server{ID: "example-echo", Version: "1.1.0", Handler: failingUpgrade{}}).Serve(context.Background(), os.Getenv("IQUOPS_PLUGIN_SOCKET"))
}
