package healthplugin

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLegacyLifecycleDoesNotContactGateway(t *testing.T) {
	dir, err := os.MkdirTemp("/tmp", "ops-health-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket := filepath.Join(dir, "gateway.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	contacted := make(chan struct{}, 1)
	go func() {
		if conn, err := listener.Accept(); err == nil {
			conn.Close()
			contacted <- struct{}{}
		}
	}()
	manager := New(t.Context(), socket, dir)
	if err := manager.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Invoke(t.Context(), "status", nil); err != nil {
		t.Fatal(err)
	}
	resumed := New(context.Background(), socket, dir)
	if err := resumed.Resume(t.Context()); err != nil {
		t.Fatal(err)
	}
	health, _ := resumed.Health(t.Context())
	if health["mode"] != "legacy-compatibility" || health["applicationHealthOwner"] != "gateway" {
		t.Fatalf("兼容进程未标记探活归属：%v", health)
	}
	select {
	case <-contacted:
		t.Fatal("兼容进程仍触发网关探活")
	case <-time.After(30 * time.Millisecond):
	}
	if err := resumed.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "enabled")); !os.IsNotExist(err) {
		t.Fatal("停止状态未持久化")
	}
	if err := resumed.Resume(t.Context()); err != nil {
		t.Fatal(err)
	}
	health, _ = resumed.Health(t.Context())
	if health["status"] != "stopped" {
		t.Fatal("停止后擅自恢复")
	}
}

func TestLegacyStartDoesNotRequireGateway(t *testing.T) {
	manager := New(t.Context(), "/missing/gateway.sock", t.TempDir())
	if err := manager.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
}
