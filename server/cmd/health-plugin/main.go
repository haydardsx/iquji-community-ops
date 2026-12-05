package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/haydardsx/iquji-community-ops/server/internal/healthplugin"
	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	manager := healthplugin.New(ctx, os.Getenv("IQUOPS_HEALTH_GATEWAY_SOCKET"), os.Getenv("IQUOPS_PLUGIN_DATA"))
	if err := manager.Resume(ctx); err != nil {
		log.Print("健康协调恢复等待网关")
	}
	server := pluginsdk.Server{ID: "iquops-health", Version: "1.0.0", Handler: manager}
	if err := server.Serve(ctx, os.Getenv("IQUOPS_PLUGIN_SOCKET")); err != nil {
		log.Fatal(err)
	}
}
