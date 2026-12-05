package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"syscall"

	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

type exampleState struct {
	Running     bool     `json:"running"`
	Permissions []string `json:"permissions"`
}
type example struct {
	dir   string
	state exampleState
}

func loadExample(dir string) (*example, error) {
	e := &example{dir: dir}
	raw, err := os.ReadFile(filepath.Join(dir, "state.json"))
	if os.IsNotExist(err) {
		return e, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &e.state); err != nil {
		return nil, err
	}
	return e, nil
}

// 配置和启停意图保存在实例数据目录，Swarm 重启容器后沿用已批准状态。
func (e *example) save(next exampleState) error {
	if err := os.MkdirAll(e.dir, 0700); err != nil {
		return err
	}
	raw, err := json.Marshal(next)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(e.dir, ".state-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(raw); err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if err = os.Rename(file.Name(), filepath.Join(e.dir, "state.json")); err != nil {
		return err
	}
	e.state = next
	return nil
}
func (e *example) Configure(_ context.Context, config pluginsdk.Object, permissions []string) error {
	if len(config) != 0 {
		return errors.New("配置无效")
	}
	for _, permission := range permissions {
		if permission != "echo" {
			return errors.New("权限无效")
		}
	}
	next := e.state
	next.Permissions = slices.Clone(permissions)
	return e.save(next)
}
func (e *example) Start(context.Context) error {
	next := e.state
	next.Running = true
	return e.save(next)
}
func (e *example) Stop(context.Context) error {
	next := e.state
	next.Running = false
	return e.save(next)
}
func (e *example) Health(context.Context) (pluginsdk.Object, error) {
	if !e.state.Running {
		return pluginsdk.Object{"status": "stopped"}, nil
	}
	return pluginsdk.Object{"status": "healthy"}, nil
}
func (e *example) Invoke(_ context.Context, action string, args pluginsdk.Object) (pluginsdk.Object, error) {
	if !e.state.Running || action != "echo" || !slices.Contains(e.state.Permissions, "echo") {
		return nil, errors.New("动作未授权")
	}
	message, ok := args["message"].(string)
	if !ok || len(message) > 200 {
		return nil, errors.New("参数无效")
	}
	return pluginsdk.Object{"message": message}, nil
}
func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	socket := os.Getenv("IQUOPS_PLUGIN_SOCKET")
	if socket == "" {
		socket = "/run/iquops/plugin.sock"
	}
	dir := os.Getenv("IQUOPS_PLUGIN_DATA")
	if dir == "" {
		dir = "/var/lib/iquops-plugin"
	}
	handler, err := loadExample(dir)
	if err != nil {
		log.Fatal(err)
	}
	server := pluginsdk.Server{ID: "example-echo", Version: "1.0.0", Handler: handler}
	if err = server.Serve(ctx, socket); err != nil {
		log.Fatal(err)
	}
}
