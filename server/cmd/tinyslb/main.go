package main

import (
	"context"
	"flag"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func main() {
	socket := flag.String("socket", envDefault("IQUOPS_PLUGIN_SOCKET", "/run/iquops/tinyslb/rpc.sock"), "实例管理 Unix socket")
	state := flag.String("state-dir", envDefault("IQUOPS_PLUGIN_DATA", "/var/lib/iquops/tinyslb"), "受限状态目录")
	dynamic := flag.String("dynamic-dir", envDefault("IQUOPS_TINYSLB_DYNAMIC_DIR", "/opt/iquops/traefik/dynamic"), "Traefik 动态配置目录")
	certs := flag.String("certificate-dir", envDefault("IQUOPS_TINYSLB_CERTIFICATE_DIR", "/opt/iquops/traefik/certificates"), "受限证书目录，与 Traefik 保持相同挂载路径")
	challenge := flag.String("challenge-url", envDefault("IQUOPS_TINYSLB_CHALLENGE_URL", "http://iquops-cert-plugin:9180"), "内部 HTTP-01 响应服务地址")
	httpAddress := flag.String("http-address", envDefault("IQUOPS_TINYSLB_HTTP_ADDRESS", "iquops-traefik:80"), "Traefik 内部 HTTP 入口")
	httpsAddress := flag.String("https-address", envDefault("IQUOPS_TINYSLB_HTTPS_ADDRESS", "iquops-traefik:443"), "Traefik 内部 HTTPS 入口")
	docker := flag.String("docker-socket", os.Getenv("IQUOPS_TINYSLB_DOCKER_SOCKET"), "内置受管协调器的 Docker 发现 socket；第三方插件禁止挂载")
	driver := flag.String("driver", "traefik", "入口驱动")
	flag.Parse()
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	if *driver != "traefik" {
		log.Fatal(gateway.ErrUnsupported)
	}
	engine, err := gateway.Open(ctx, *state, &gateway.TraefikDriver{DynamicDir: *dynamic, CertificateDir: *certs, ChallengeURL: *challenge, HTTPAddress: *httpAddress, HTTPSAddress: *httpsAddress})
	if err != nil {
		log.Fatal(err)
	}
	defer engine.Close()
	if *docker != "" {
		engine.EnableDockerDiscovery(*docker)
	}
	go engine.Run(ctx)
	provider := &gateway.SingleNodeGatewayAdapter{GatewayProvider: engine}
	if certificateSocket := os.Getenv("IQUOPS_TINYSLB_CERTIFICATE_SOCKET"); certificateSocket != "" {
		go func() {
			if err := gateway.ServeCertificateUnix(ctx, certificateSocket, provider); err != nil {
				log.Printf("证书通信接口启动失败 %v", err)
				cancel()
			}
		}()
	}
	if err = gateway.ServeUnix(ctx, *socket, provider); err != nil {
		log.Fatal(err)
	}
}

func envDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
