package application

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type deploymentDockerExecutor struct {
	fakeServerRuntimeExecutor
	installs          int
	readyAfterInstall bool
}

func (e *deploymentDockerExecutor) InstallDockerEngine(_ context.Context, in ServerRuntimeExecutionInput) (domain.Object, error) {
	e.installs++
	if !in.DockerInitializeOnly {
		panic("部署插件必须使用首次安装模式")
	}
	e.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": e.readyAfterInstall}}
	return domain.Object{"metrics": domain.Object{"docker": true}}, nil
}

func TestDeploymentInstanceNeverInstallsDocker(t *testing.T) {
	for _, scenario := range []string{"missing", "existing", "unavailable", "query", "start", "verify-failed"} {
		t.Run(scenario, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			metrics := domain.Object{"ssh": true, "docker": false, "dockerStatus": "missing"}
			if scenario == "existing" {
				metrics["docker"] = true
			}
			if scenario == "unavailable" {
				metrics["dockerStatus"] = "unavailable"
			}
			e := &deploymentDockerExecutor{readyAfterInstall: scenario != "verify-failed"}
			r.ServerRuntimeExecutor = e
			task := domain.Task{Action: "install_plugin", TargetKind: "server", TargetID: "srv_gateway"}
			if scenario == "query" {
				task.Action = "invoke_plugin_action"
			}
			if scenario == "start" {
				task.Action = "start_plugin"
			}
			input, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
			if err != nil {
				t.Fatal(err)
			}
			e.probeResult = domain.Object{"metrics": metrics}
			manifest, _ := pluginManifest(pluginPackage(domain.State{}, "iquops-deploy@1.0.0"))
			err = r.preparePluginEnvironment(ctx, task, input, manifest)
			if scenario == "existing" && err != nil {
				t.Fatal(err)
			}
			if (scenario == "missing" || scenario == "unavailable") && err == nil {
				t.Fatal("缺少环境未阻断")
			}
			if e.installs != 0 {
				t.Fatal("插件隐式安装 Docker")
			}
		})
	}
}

func TestDeploymentDockerInitializationStopsWhenRuntimeAppears(t *testing.T) {
	for _, presence := range []string{"present", "missing"} {
		t.Run(presence, func(t *testing.T) {
			marker := filepath.Join(t.TempDir(), "installed")
			script := dockerInitializationScript("conflicts='containerd runc'\ntest -z \"$conflicts\"\ntouch " + shellQuote(marker))
			script = strings.Replace(script, dockerPresenceCommand, "printf "+presence, 1)
			output, err := exec.Command("sh", "-c", script).CombinedOutput()
			_, installed := os.Stat(marker)
			if presence == "missing" {
				if err != nil || installed != nil {
					t.Fatal(err, string(output))
				}
			} else if err == nil || installed == nil || !strings.Contains(string(output), "SERVER_DOCKER_REQUIRED") {
				t.Fatal("Docker 在安装前出现时没有保留原环境", err, string(output))
			}
		})
	}
}
