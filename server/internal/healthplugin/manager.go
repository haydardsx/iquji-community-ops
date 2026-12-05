// Package healthplugin 保留旧健康插件的生命周期协议；应用探活由网关独立执行。
package healthplugin

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

type Manager struct {
	Socket, DataDir string
	mu              sync.Mutex
	enabled         bool
	lastAt          time.Time
}

// New 保留旧进程启动参数，网关 socket 不再用于发起探活。
func New(_ context.Context, socket, dir string) *Manager {
	return &Manager{Socket: socket, DataDir: dir}
}
func (m *Manager) Configure(_ context.Context, c pluginsdk.Object, _ []string) error {
	if len(c) > 0 {
		return errors.New("HEALTH_PLUGIN_CONFIG_INVALID")
	}
	return nil
}
func (m *Manager) Start(context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := os.MkdirAll(m.DataDir, 0700); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(m.DataDir, "enabled"), []byte("1"), 0600); err != nil {
		return err
	}
	m.enabled, m.lastAt = true, time.Now()
	return nil
}
func (m *Manager) Stop(context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := os.Remove(filepath.Join(m.DataDir, "enabled")); err != nil && !os.IsNotExist(err) {
		return err
	}
	m.enabled, m.lastAt = false, time.Now()
	return nil
}
func (m *Manager) Resume(ctx context.Context) error {
	if _, err := os.Stat(filepath.Join(m.DataDir, "enabled")); err == nil {
		return m.Start(ctx)
	} else if !os.IsNotExist(err) {
		return err
	}
	return nil
}
func (m *Manager) Health(context.Context) (pluginsdk.Object, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	status := "stopped"
	if m.enabled {
		status = "healthy"
	}
	return pluginsdk.Object{"status": status, "checkedAt": m.lastAt.UTC().Format(time.RFC3339), "mode": "legacy-compatibility", "applicationHealthOwner": "gateway"}, nil
}
func (m *Manager) Invoke(ctx context.Context, action string, _ pluginsdk.Object) (pluginsdk.Object, error) {
	if action != "status" {
		return nil, errors.New("PLUGIN_ACTION_UNDECLARED")
	}
	return m.Health(ctx)
}
