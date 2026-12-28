package application

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

// SSH 上传与容器由夹具模拟，签发 RPC 使用实际守护进程，验证两种插件的安装顺序。
func TestStandaloneCertificateBeforeGatewayThroughSSH(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	repo := t.TempDir()
	if err := os.MkdirAll(filepath.Join(repo, "runtime"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"iquops-cert-plugin", "iquops-tinyslb"} {
		if err := os.WriteFile(filepath.Join(repo, "runtime", name+"-linux-amd64"), []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	daemon, err := certplugin.NewDaemon(ctx, t.TempDir(), certplugin.GatewayBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer daemon.Close()
	var mu sync.Mutex
	var containers []string
	created := map[string]string{}
	_, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		mu.Lock()
		defer mu.Unlock()
		if strings.Contains(command, "docker service") || strings.Contains(command, "Swarm") || strings.Contains(command, "overlay") {
			t.Error("独立容器意外访问集群", command)
			return "", 1
		}
		switch {
		case command == "docker container ls -a --format '{{.Names}}'":
			return strings.Join(containers, "\n"), 0
		case command == "uname -m":
			return "x86_64", 0
		case strings.HasPrefix(command, "docker image inspect "):
			return "", 0
		case strings.HasPrefix(command, "set -e\ninstall -d"):
			if !strings.Contains(command, certificateSocketDir) || !strings.Contains(command, "--driver bridge") {
				t.Error("独立安装没有准备受限目录和桥接网络")
			}
			return "", 0
		case strings.HasPrefix(command, "set -e\nservice_name="):
			if !slices.Contains(containers, "iquops-plugin-cert-one") {
				t.Error("证书安装期间创建了网关")
			}
			containers = append(containers, "iquops-traefik")
			return "deployed", 0
		case command == "docker container inspect 'iquops-traefik'":
			raw, _ := json.Marshal([]domain.Object{compatiblePluginGateway()})
			return string(raw), 0
		case strings.HasPrefix(command, "'docker' 'container' 'run'"):
			for _, name := range []string{"iquops-plugin-cert-one", "iquops-plugin-gw-one"} {
				if strings.Contains(command, shellQuote(name)) {
					if slices.Contains(containers, name) {
						t.Error("重复创建插件容器")
						return "", 1
					}
					created[name] = command
					containers = append(containers, name)
					return "", 0
				}
			}
		case strings.HasPrefix(command, "curl "):
			if strings.Contains(command, "/cert-one/") {
				return certificateAdoptionRPC(daemon, input), 0
			}
			var req struct{ ID, Method string }
			if json.NewDecoder(input).Decode(&req) != nil {
				return "", 1
			}
			result := domain.Object{}
			switch req.Method {
			case "plugin.handshake":
				result = domain.Object{"id": "iquops-tinyslb", "version": "1.0.0", "protocolVersion": 1}
			case "plugin.health":
				result = domain.Object{"status": "healthy"}
			case "plugin.start", "plugin.configure":
			default:
				t.Error("非预期调用", req.Method)
				return "", 1
			}
			raw, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": req.ID, "result": result})
			return string(raw), 0
		}
		t.Error("非预期命令", command)
		return "", 1
	})
	server["id"] = "node-one"
	executor := NewBuiltinPluginExecutor(platform.Config{RepositoryRoot: repo})
	for _, item := range []struct {
		plugin, id string
		config     domain.Object
	}{
		{"iquops-cert", "cert-one", domain.Object{"provider": "letsencrypt", "termsAccepted": true}},
		{"iquops-tinyslb", "gw-one", domain.Object{"driver": "traefik"}},
	} {
		manifest, err := pluginManifest(pluginPackage(domain.EmptyState(), item.plugin+"@1.0.0"))
		if err != nil || len(manifest.Dependencies) != 0 || len(manifest.EnvironmentRequirements) != 1 || manifest.EnvironmentRequirements[0].Capability != "container.runtime" {
			t.Fatal("安装前置条件错误", item.plugin, err)
		}
		instance := domain.Object{"id": item.id, "pluginId": item.plugin, "serverId": server["id"]}
		result, err := executor.Execute(ctx, PluginExecutionInput{Manifest: manifest, Instance: instance, Action: "install_plugin", Server: server, SSHKey: key, Config: item.config, Permissions: manifest.Permissions})
		if err != nil || result["status"] != "running" || objectMapFromAny(result["health"])["status"] != "healthy" {
			t.Fatal("独立安装失败", item.plugin, result, err)
		}
		if item.plugin == "iquops-tinyslb" && result["tinyslbSocket"] != pluginRemoteRoot(instance)+"/rpc/plugin.sock" {
			t.Fatal("未登记受管网关通信地址")
		}
	}
	mu.Lock()
	defer mu.Unlock()
	cert, gw := created["iquops-plugin-cert-one"], created["iquops-plugin-gw-one"]
	if len(created) != 2 || !strings.Contains(cert, certificateSocketDir+",target=/run/iquops-gateway,readonly") || !strings.Contains(gw, "IQUOPS_TINYSLB_CERTIFICATE_SOCKET="+certificateSocket) ||
		!strings.Contains(cert, certificateResponderAlias(server)) || !strings.Contains(gw, "http://"+certificateResponderAlias(server)+":9180") ||
		strings.Contains(cert, "gw-one") || strings.Contains(cert+gw, "docker.sock") {
		t.Fatal("证书与网关未使用独立通信接口")
	}
}
