package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/pluginhost"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	socket := "/run/iquops-host/host.sock"
	if info, err := os.Lstat(socket); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			log.Fatal("宿主 socket 被其他文件占用")
		}
		if err = os.Remove(socket); err != nil {
			log.Fatal(err)
		}
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		log.Fatal(err)
	}
	defer listener.Close()
	// 先设置权限再交给插件用户；仅授予 CHOWN 的宿主不持有 FOWNER。
	if err = os.Chmod(socket, 0600); err != nil {
		log.Fatal(err)
	}
	if err = os.Chown(socket, 65532, 65532); err != nil {
		log.Fatal(err)
	}
	server := &http.Server{Handler: &pluginhost.Host{PolicyPath: "/policy/policy.json", DataDir: "/data", DockerSocket: "/var/run/docker.sock"}, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, MaxHeaderBytes: 8192}
	go func() {
		<-ctx.Done()
		stop, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		_ = server.Shutdown(stop)
	}()
	if err = server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
