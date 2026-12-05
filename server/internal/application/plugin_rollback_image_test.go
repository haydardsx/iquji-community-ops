package application

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestPluginUpgradeRestartKeepsOriginalImageWithSnapshot(t *testing.T) {
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("当前平台没有 POSIX shell，远端脚本由 Linux 验收覆盖")
	}
	for _, scenario := range []string{"fresh", "restart", "missing-image"} {
		t.Run(scenario, func(t *testing.T) {
			const oldImage = "iquops-builtin-example:old"
			const newImage = "iquops-builtin-example:new"
			root := t.TempDir()
			write := func(name, data string) {
				t.Helper()
				file := filepath.Join(root, name)
				if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(file, []byte(data), 0600); err != nil {
					t.Fatal(err)
				}
			}
			instance := domain.Object{"id": "plugin-resume", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "version": "1.0.0", "previousImage": oldImage, "config": domain.Object{}, "permissions": []string{}}
			write("data/state", "old-state")
			if scenario != "fresh" {
				instance["previousImage"] = newImage
				write("data/state", "candidate-state")
				write("rollback-data/state", "old-state")
				write("rollback-source", "iquops-tinyslb@1.0.0")
				if scenario == "restart" {
					write("rollback-image", oldImage)
				}
			}
			remoteRoot := pluginRemoteRoot(instance)
			var mutations, rollbacks int
			client, _, _ := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
				if strings.HasPrefix(command, "docker service scale --detach=false ") {
					mutations++
					if data, err := os.ReadFile(filepath.Join(root, "rollback-image")); err != nil || string(data) != oldImage {
						t.Error("停旧实例前没有固定原镜像", err)
						return "", 1
					}
					return "", 0
				}
				if strings.HasPrefix(command, "docker service update ") {
					mutations++
					rollbacks++
					if !strings.Contains(command, "--image "+shellQuote(oldImage)) || strings.Contains(command, newImage) {
						t.Error("恢复使用了候选镜像", command)
						return "", 1
					}
					return "", 0
				}
				if strings.HasPrefix(command, "curl ") {
					var request struct {
						ID     string
						Method string
					}
					if err := json.NewDecoder(input).Decode(&request); err != nil {
						t.Error(err)
						return "", 1
					}
					result := domain.Object{}
					switch request.Method {
					case "plugin.handshake":
						result = domain.Object{"id": "iquops-tinyslb", "version": "1.0.0", "protocolVersion": 1}
					case "plugin.health":
						result["status"] = "healthy"
					case "plugin.configure", "plugin.start":
					default:
						t.Error("出现未预期插件请求", request.Method)
						return "", 1
					}
					raw, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": request.ID, "result": result})
					return string(raw), 0
				}
				command = strings.ReplaceAll(command, remoteRoot, root)
				if strings.Contains(command, "/opt/iquops") || strings.Contains(command, "docker ") {
					t.Error("测试命令越过临时目录", command)
					return "", 1
				}
				cmd := exec.Command("sh", "-c", command)
				cmd.Stdin = input
				out, err := cmd.CombinedOutput()
				if err != nil {
					return string(out), 1
				}
				return string(out), 0
			})
			err := snapshotPluginUpgrade(context.Background(), client, PluginExecutionInput{Action: "upgrade_plugin", OperationID: "upgrade", Instance: instance, Manifest: plugins.Manifest{ID: "iquops-tinyslb", Version: "1.0.0"}})
			if scenario == "missing-image" {
				if err == nil || err.Error() != "PLUGIN_ROLLBACK_IMAGE_REQUIRED" || mutations != 0 {
					t.Fatal("缺少原镜像时不得猜测恢复或修改实例", err, mutations)
				}
				return
			}
			if err != nil || instance["previousImage"] != oldImage {
				t.Fatal("未恢复固定的旧镜像", err, instance["previousImage"])
			}
			if scenario == "restart" && rollbacks != 1 {
				t.Fatal("重启没有恢复未完成升级", rollbacks)
			}
			for _, name := range []string{"data/state", "rollback-data/state"} {
				if data, err := os.ReadFile(filepath.Join(root, name)); err != nil || string(data) != "old-state" {
					t.Fatal("新升级快照不再对应原数据", name, err)
				}
			}
		})
	}
}
