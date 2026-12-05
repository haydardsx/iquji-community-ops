package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	root := env("IQUOPS_PLUGIN_DATA", "/var/lib/iquops-plugin")
	d, err := certplugin.NewDaemon(ctx, root, certplugin.GatewayBinder{})
	if err != nil {
		log.Print("CERTIFICATE_PLUGIN_START_FAILED")
		os.Exit(1)
	}
	defer d.Close()
	server := &http.Server{Addr: env("IQUOPS_CERT_HTTP_ADDRESS", ":9180"), Handler: d.ChallengeHandler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	relayServer := &http.Server{Addr: env("IQUOPS_CERT_RELAY_ADDRESS", ":9181"), Handler: d.RelayHandler(), TLSConfig: d.RelayTLSConfig(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 30 * time.Second}
	errorsC := make(chan error, 3)
	go func() { errorsC <- server.ListenAndServe() }()
	go func() { errorsC <- relayServer.ListenAndServeTLS("", "") }()
	go func() {
		errorsC <- certplugin.ServeUnix(ctx, env("IQUOPS_PLUGIN_SOCKET", "/run/iquops/plugin.sock"), d.RPCHandler())
	}()
	select {
	case <-ctx.Done():
	case err = <-errorsC:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Print("CERTIFICATE_PLUGIN_SERVE_FAILED")
		}
	}
	cancel()
	shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	_ = server.Shutdown(shutdown)
	_ = relayServer.Shutdown(shutdown)
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
