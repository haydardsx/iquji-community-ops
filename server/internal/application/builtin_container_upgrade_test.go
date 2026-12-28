package application

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

// 通过真实 SSH 传输注入 Docker 清理故障，不连接远端主机或公开制品源。
func TestBuiltinContainerUpgradeCleanupKeepsVerifiedVersion(t *testing.T) {
	for _, pluginID := range []string{"iquops-cert", "iquops-tinyslb"} {
		for _, stopped := range []bool{false, true} {
			for _, failure := range []string{"none", "container-cleanup", "data-cleanup", "health"} {
				name := pluginID + "/running/" + failure
				if stopped {
					name = pluginID + "/stopped/" + failure
				}
				t.Run(name, func(t *testing.T) {
					ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
					defer cancel()
					repo := t.TempDir()
					if err := os.Mkdir(filepath.Join(repo, "runtime"), 0700); err != nil {
						t.Fatal(err)
					}
					binary := "iquops-cert-plugin-linux-amd64"
					if pluginID == "iquops-tinyslb" {
						binary = "iquops-tinyslb-linux-amd64"
					}
					if err := os.WriteFile(filepath.Join(repo, "runtime", binary), []byte("verified-plugin-fixture"), 0600); err != nil {
						t.Fatal(err)
					}
					instance := domain.Object{"id": "upgrade-one", "pluginId": pluginID, "version": "0.9.0", "status": "running"}
					if stopped {
						instance["status"] = "stopped"
					}
					service, root := pluginServiceName(instance), pluginRemoteRoot(instance)
					var mu sync.Mutex
					current, previous, running, upgraded, snapshot := true, false, !stopped, false, false
					privateData, cleanups, restores := "private-old", 0, 0
					_, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
						mu.Lock()
						defer mu.Unlock()
						switch {
						case command == "docker container ls -a --format '{{.Names}}'":
							names := []string{"iquops-traefik"}
							if current {
								names = append(names, service)
							}
							if previous {
								names = append(names, service+"-previous")
							}
							return strings.Join(names, "\n"), 0
						case strings.HasPrefix(command, "docker container inspect --format '{{json .Config.Labels}}'"):
							raw, _ := json.Marshal(map[string]string{"iquops.owner": "iquops", "iquops.plugin-instance": "upgrade-one", "iquops.plugin-id": pluginID})
							return string(raw), 0
						case strings.HasPrefix(command, "docker container inspect --format '{{.State.Running}}'"):
							if running {
								return "true", 0
							}
							return "false", 0
						case command == "docker container inspect 'iquops-traefik'":
							raw, _ := json.Marshal([]domain.Object{compatiblePluginGateway()})
							return string(raw), 0
						case command == "uname -m":
							return "x86_64", 0
						case strings.HasPrefix(command, "docker image inspect "), strings.HasPrefix(command, "set -e\ninstall -d"):
							return "", 0
						case command == pluginSnapshotCommand(root)+"\ndocker container rename "+shellQuote(service)+" "+shellQuote(service+"-previous"):
							current, previous, snapshot = false, true, true
							return "", 0
						case strings.HasPrefix(command, "'docker' 'container' 'run'"):
							current, running, upgraded, privateData = true, true, true, "private-new"
							return "", 0
						case command == "docker container stop "+shellQuote(service):
							running = false
							return "", 0
						case command == "docker container start "+shellQuote(service):
							running = true
							return "", 0
						case command == "docker container rm "+shellQuote(service+"-previous")+" && rm -rf -- "+shellQuote(root+"/rollback-data"):
							cleanups++
							if failure == "container-cleanup" {
								return "", 1
							}
							previous = false
							if failure == "data-cleanup" {
								return "", 1
							}
							snapshot = false
							return "", 0
						case command == "docker container rm -f "+shellQuote(service):
							current, running = false, false
							return "", 0
						case strings.HasPrefix(command, "set -e\ntest -d "+shellQuote(root+"/rollback-data")):
							restores++
							current, previous, snapshot, upgraded, privateData = true, false, false, false, "private-old"
							return "", 0
						case strings.HasPrefix(command, "curl "):
							var req struct{ ID, Method string }
							if json.NewDecoder(input).Decode(&req) != nil {
								return "", 1
							}
							result := domain.Object{}
							switch req.Method {
							case "plugin.handshake":
								version := "0.9.0"
								if upgraded {
									version = "1.0.0"
								}
								result = domain.Object{"id": pluginID, "version": version, "protocolVersion": 1}
							case "plugin.health":
								result["status"] = "healthy"
								if failure == "health" && upgraded {
									result["status"] = "unhealthy"
								}
							case "plugin.configure", "plugin.start", "plugin.stop":
							default:
								t.Error("非预期插件调用", req.Method)
								return "", 1
							}
							raw, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": req.ID, "result": result})
							return string(raw), 0
						default:
							t.Error("非预期远端命令", command)
							return "", 1
						}
					})
					manifest, err := pluginManifest(pluginPackage(domain.EmptyState(), pluginID+"@1.0.0"))
					if err != nil {
						t.Fatal(err)
					}
					config := domain.Object{"provider": "letsencrypt", "termsAccepted": true}
					if pluginID == "iquops-tinyslb" {
						config = domain.Object{"driver": "traefik"}
					}
					result, err := NewBuiltinPluginExecutor(platform.Config{RepositoryRoot: repo}).Execute(ctx, PluginExecutionInput{
						Manifest: manifest, Instance: instance, Action: "upgrade_plugin", Server: server, SSHKey: key, Config: config, Permissions: manifest.Permissions,
					})
					mu.Lock()
					defer mu.Unlock()
					if failure == "health" {
						if err == nil || err.Error() != "PLUGIN_HEALTH_FAILED" || restores != 1 || cleanups != 0 || upgraded || privateData != "private-old" || running == stopped {
							t.Fatal("健康失败未恢复旧容器、私有数据及运行状态", result, err, restores, cleanups, privateData, running)
						}
						return
					}
					wantStatus := "running"
					if stopped {
						wantStatus = "stopped"
					}
					pending := failure != "none"
					if err != nil || result["version"] != "1.0.0" || result["status"] != wantStatus || (result["snapshotCleanupPending"] == true) != pending || restores != 0 || cleanups != 1 || !upgraded || !current || running == stopped || privateData != "private-new" || snapshot != pending {
						t.Fatal("已核验升级被清理结果覆盖或错误恢复", result, err, restores, cleanups, privateData, running, snapshot)
					}
					if previous != (failure == "container-cleanup") {
						t.Fatal("旧容器清理状态不符", previous)
					}
				})
			}
		}
	}
}
