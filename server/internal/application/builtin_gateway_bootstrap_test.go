package application

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

func TestGatewayPluginInitializesMissingAndOnlyAdoptsExisting(t *testing.T) {
	for _, scenario := range []string{"missing", "existing", "incompatible", "query-failed", "start-missing", "configure-missing", "configure-implicit"} {
		t.Run(scenario, func(t *testing.T) {
			var mu sync.Mutex
			creates, inspections := 0, 0
			gateway := compatiblePluginGateway()
			if scenario == "incompatible" {
				objectMapFromAny(objectMapFromAny(objectMapFromAny(gateway["Spec"])["TaskTemplate"])["ContainerSpec"])["Mounts"] = []domain.Object{}
			}
			client, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
				mu.Lock()
				defer mu.Unlock()
				switch {
				case strings.HasPrefix(command, "docker service ls "):
					if scenario == "query-failed" {
						return "", 1
					}
					if scenario == "missing" || scenario == "start-missing" || scenario == "configure-missing" || scenario == "configure-implicit" {
						return "", 0
					}
					return "iquops-traefik", 0
				case command == "docker container ls -a --format '{{.Names}}'":
					return "", 0
				case strings.HasPrefix(command, "set -e\nservice_name="):
					creates++
					return "deployed", 0
				case command == "docker service inspect 'iquops-traefik'":
					inspections++
					raw, _ := json.Marshal([]domain.Object{gateway})
					return string(raw), 0
				default:
					t.Error("入口初始化出现非预期命令", command)
					return "", 1
				}
			})
			action := "install_plugin"
			if scenario == "start-missing" {
				action = "start_plugin"
			}
			config := domain.Object{}
			if strings.HasPrefix(scenario, "configure-") {
				action = "configure_plugin"
			}
			if scenario == "configure-missing" {
				config["driver"] = "traefik"
			}
			_, err := NewBuiltinPluginExecutor(platform.Config{}).gatewayForPlugin(context.Background(), client, PluginExecutionInput{Action: action, Server: server, Config: config}, "node-one")
			mu.Lock()
			defer mu.Unlock()
			if scenario == "missing" || scenario == "existing" || scenario == "configure-missing" {
				if err != nil || inspections != 1 {
					t.Fatal("入口没有回读校验", err, inspections)
				}
			} else if err == nil {
				t.Fatal("不可接管入口没有阻断")
			}
			if scenario == "incompatible" && err.Error() != "GATEWAY_ADOPTION_MAINTENANCE_REQUIRED" {
				t.Fatal("不兼容配置应明确提示维护", err)
			}
			if (creates == 1) != (scenario == "missing" || scenario == "configure-missing") {
				t.Fatal("已有入口或非安装操作不应创建服务", creates)
			}
		})
	}
}

func compatiblePluginGateway() domain.Object {
	return domain.Object{"Spec": domain.Object{
		"Name": "iquops-traefik", "Labels": domain.Object{"iquops.owner": "iquops", "iquops.component": "traefik_gateway"},
		"Mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}},
		"TaskTemplate": domain.Object{
			"Placement": domain.Object{"Constraints": []string{"node.role==manager", "node.id==node-one"}},
			"ContainerSpec": domain.Object{
				"Args": []string{"--providers.file.directory=" + traefikRemoteRoot + "/dynamic", "--providers.file.watch=true", "--entrypoints.web.address=:80", "--entrypoints.websecure.address=:443"},
				"Mounts": []domain.Object{
					{"Type": "bind", "Source": traefikRemoteRoot + "/dynamic", "Target": traefikRemoteRoot + "/dynamic"},
					{"Type": "bind", "Source": traefikRemoteRoot + "/certificates", "Target": "/certificates"},
				},
			},
		},
		"EndpointSpec": domain.Object{"Ports": []domain.Object{
			{"TargetPort": 80, "PublishedPort": 80, "Protocol": "tcp", "PublishMode": "host"},
			{"TargetPort": 443, "PublishedPort": 443, "Protocol": "tcp", "PublishMode": "host"},
		}},
	}}
}

func TestGatewayPluginInstallationUsesFreshRuntimeProbe(t *testing.T) {
	for _, ready := range []bool{true, false} {
		r, store, ctx := newFrpRuntime(t)
		seedFrpServer(t, ctx, store, true)
		r.BuiltinPluginExecutor = &fakePluginExecutor{}
		r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{probeResult: domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "traefik": ready}}}
		manifest, err := pluginManifest(pluginPackage(domain.State{}, "iquops-tinyslb@1.0.0"))
		if err != nil {
			t.Fatal(err)
		}
		_, err = r.executeBuiltinPlugin(ctx, domain.Task{Action: "install_plugin", TargetKind: "server", TargetID: "srv_gateway"}, PluginExecutionInput{Manifest: manifest})
		if ready && err != nil || !ready && (err == nil || err.Error() != "TRAEFIK_POST_INSTALL_PROBE_FAILED") {
			t.Fatal("插件健康不能替代入口真实探测", ready, err)
		}
		state, _ := store.LoadState(ctx)
		if serverRuntimeMetrics(findObject(state.Servers, "srv_gateway"))["traefik"] != ready {
			t.Fatal("服务器没有保存最新入口事实")
		}
	}
}

// 实际执行初始化脚本，以受控 Docker 命令验证并发冲突不会删除入口或证书。
func TestGatewayInitializationScriptPreservesExistingAndConcurrentEntrypoints(t *testing.T) {
	for _, scenario := range []string{"missing", "existing", "concurrent", "container"} {
		t.Run(scenario, func(t *testing.T) {
			dir := t.TempDir()
			root := filepath.Join(dir, "gateway")
			if err := os.MkdirAll(filepath.Join(root, "acme"), 0700); err != nil {
				t.Fatal(err)
			}
			material := filepath.Join(root, "acme", "acme.json")
			if err := os.WriteFile(material, []byte("preserved-certificate-material"), 0600); err != nil {
				t.Fatal(err)
			}
			fakeDocker := `#!/bin/sh
set -e
printf '%s\n' "$*" >> "$GATEWAY_TEST_DIR/commands"
case "$1 $2" in
  'service ls')
    count=0
    if test -f "$GATEWAY_TEST_DIR/list-count"; then count=$(cat "$GATEWAY_TEST_DIR/list-count"); fi
    count=$((count + 1))
    printf '%s' "$count" > "$GATEWAY_TEST_DIR/list-count"
    if test -f "$GATEWAY_TEST_DIR/created"; then printf 'iquops-traefik|1/1\n'
    elif test "$GATEWAY_TEST_SCENARIO" = existing || { test "$GATEWAY_TEST_SCENARIO" = concurrent && test "$count" -ge 2; }; then printf 'iquops-traefik\n'; fi
    ;;
  'container ls') test "$GATEWAY_TEST_SCENARIO" != container || printf 'iquops-traefik\n' ;;
  'info --format')
    case "$3" in *LocalNodeState*) printf active ;; *ControlAvailable*) printf true ;; *NodeID*) printf node-one ;; esac
    ;;
  'network inspect') printf 'overlay|swarm\n' ;;
  'image inspect') exit 0 ;;
  'service create') touch "$GATEWAY_TEST_DIR/created" ;;
  'service inspect') test -f "$GATEWAY_TEST_DIR/created" ;;
  *) printf 'unexpected command\n' >&2; exit 91 ;;
esac
`
			if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(fakeDocker), 0700); err != nil {
				t.Fatal(err)
			}
			script := traefikInstallScript(TraefikRuntimeExecutionInput{InitializeOnly: true})
			script = strings.ReplaceAll(script, traefikRemoteRoot, root)
			command := exec.Command("sh", "-c", script)
			command.Env = append(os.Environ(), "PATH="+dir+":"+os.Getenv("PATH"), "GATEWAY_TEST_DIR="+dir, "GATEWAY_TEST_SCENARIO="+scenario)
			output, err := command.CombinedOutput()
			_, createdErr := os.Stat(filepath.Join(dir, "created"))
			if scenario == "missing" {
				if err != nil || createdErr != nil {
					t.Fatal("缺失入口未完成初始化", err, string(output))
				}
			} else if err == nil || createdErr == nil || !strings.Contains(string(output), "GATEWAY_ADOPTION_MAINTENANCE_REQUIRED") {
				t.Fatal("未安全拒绝既有或并发入口", err, string(output))
			}
			calls, _ := os.ReadFile(filepath.Join(dir, "commands"))
			for _, forbidden := range []string{"service rm", "service update", "rm -f", "certificatesresolvers."} {
				if strings.Contains(string(calls), forbidden) {
					t.Fatal("初始化修改既有入口或启用了第二签发负责人", string(calls))
				}
			}
			if content, err := os.ReadFile(material); err != nil || string(content) != "preserved-certificate-material" {
				t.Fatal("已有证书材料发生变化", err)
			}
		})
	}
}
