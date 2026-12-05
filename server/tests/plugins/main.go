// 插件验收客户端只访问本次创建的命名卷与实例 socket。
package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
	"github.com/haydardsx/iquji-community-ops/server/internal/pluginhost"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type object = map[string]any

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run() error {
	if filepath.Base(os.Args[0]) == "curl" {
		return fixtureCurl()
	}
	if len(os.Args) < 2 {
		return errors.New("需要验收操作")
	}
	if os.Args[1] == "installer" {
		return runInstaller()
	}
	if os.Args[1] == "bad-plugin" {
		return runFailingUpgrade()
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	switch os.Args[1] {
	case "seed":
		for _, dir := range []string{"/plugin-rpc", "/plugin-data", "/host-rpc", "/host-data", "/policy"} {
			if err := os.Chmod(dir, 0700); err != nil {
				return err
			}
		}
		for _, dir := range []string{"/plugin-rpc", "/plugin-data"} {
			if err := os.Chown(dir, 65532, 65532); err != nil {
				return err
			}
		}
		if err := os.Chmod("/host-rpc", 0755); err != nil {
			return err
		}
		if err := setPolicy(true); err != nil {
			return err
		}
		return importPackage(ctx)
	case "start":
		if _, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.handshake", object{"protocolVersion": 1}); err != nil {
			return err
		}
		if _, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.configure", object{"config": object{}, "permissions": []string{"echo"}}); err != nil {
			return err
		}
		if _, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.start", object{}); err != nil {
			return err
		}
		return verifyEcho(ctx)
	case "verify":
		return verifyEcho(ctx)
	case "host":
		params := object{"instanceId": os.Getenv("INSTANCE"), "pluginId": "example-echo", "capability": "secret"}
		got, err := rpc(ctx, "/host-rpc/host.sock", "host.secret.read", params)
		if err != nil || got["value"] != "acceptance-only" {
			return fmt.Errorf("受控秘密读取失败: %w", err)
		}
		params["instanceId"] = "another-instance"
		if _, err = rpc(ctx, "/host-rpc/host.sock", "host.secret.read", params); err == nil {
			return errors.New("跨实例秘密访问未拒绝")
		}
		params["instanceId"], params["capability"] = os.Getenv("INSTANCE"), "settings"
		params["value"] = object{"message": "已批准"}
		if _, err = rpc(ctx, "/host-rpc/host.sock", "host.configuration.write", params); err != nil {
			return err
		}
		delete(params, "value")
		got, err = rpc(ctx, "/host-rpc/host.sock", "host.configuration.read", params)
		if err != nil || got["value"].(map[string]any)["message"] != "已批准" {
			return errors.New("受控配置未持久化")
		}
		params["capability"] = "instance"
		got, err = rpc(ctx, "/host-rpc/host.sock", "host.instance.query", params)
		if err != nil || got["serviceName"] != os.Getenv("SERVICE") || got["replicas"] != float64(1) {
			return fmt.Errorf("受控 Docker 归属查询失败: %w", err)
		}
		return nil
	case "revoke":
		if _, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.configure", object{"config": object{}, "permissions": []string{}}); err != nil {
			return err
		}
		return setPolicy(false)
	case "denied":
		if err := verifyEcho(ctx); err == nil {
			return errors.New("插件权限撤销未生效")
		}
		if _, err := rpc(ctx, "/host-rpc/host.sock", "host.secret.read", object{"instanceId": os.Getenv("INSTANCE"), "pluginId": "example-echo", "capability": "secret"}); err == nil {
			return errors.New("宿主权限撤销未生效")
		}
		return nil
	case "stop":
		if _, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.stop", object{}); err != nil {
			return err
		}
		got, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.health", object{})
		if err != nil || got["status"] != "stopped" {
			return errors.New("停止状态未生效")
		}
		return nil
	default:
		return errors.New("未知验收操作")
	}
}
func verifyEcho(ctx context.Context) error {
	got, err := rpc(ctx, "/plugin-rpc/plugin.sock", "plugin.invoke", object{"action": "echo", "arguments": object{"message": "验收"}})
	if err != nil {
		return err
	}
	if got["message"] != "验收" {
		return errors.New("回声动作结果不匹配")
	}
	return nil
}
func rpc(ctx context.Context, socket, method string, params object) (object, error) {
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	defer transport.CloseIdleConnections()
	raw, _ := json.Marshal(object{"jsonrpc": "2.0", "id": "acceptance:" + method, "method": method, "params": params})
	req, _ := http.NewRequestWithContext(ctx, "POST", "http://localhost/rpc", bytes.NewReader(raw))
	response, err := (&http.Client{Transport: transport, Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	var out struct {
		Result object `json:"result"`
		Error  any    `json:"error"`
	}
	raw, err = io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil || response.StatusCode != 200 || json.Unmarshal(raw, &out) != nil || out.Error != nil {
		return nil, errors.New("RPC 请求被拒绝")
	}
	return out.Result, nil
}
func setPolicy(enabled bool) error {
	permissions := []string{}
	if enabled {
		permissions = []string{"echo"}
	}
	policy := pluginhost.Policy{InstanceID: os.Getenv("INSTANCE"), PluginID: "example-echo", Permissions: permissions,
		Capabilities: []plugins.HostCapability{{Name: "secret", Kind: "secret-read", Permission: "echo"}, {Name: "instance", Kind: "instance-query", Permission: "echo"}, {Name: "settings", Kind: "configuration", Permission: "echo", Schema: json.RawMessage(`{"type":"object","additionalProperties":false,"properties":{"message":{"type":"string"}},"required":["message"]}`)}},
		Bindings:     []plugins.HostBinding{{Name: "secret", SecretRef: "secret-test"}, {Name: "instance"}, {Name: "settings"}}, Secrets: map[string]string{"secret-test": "acceptance-only"}, Resource: object{"serviceName": os.Getenv("SERVICE"), "version": "1.0.0"}}
	raw, _ := json.Marshal(policy)
	if err := os.WriteFile("/policy/policy.pending", raw, 0600); err != nil {
		return err
	}
	return os.Rename("/policy/policy.pending", "/policy/policy.json")
}
func importPackage(ctx context.Context) error {
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	m := plugins.Manifest{ID: "example-echo", Name: "回声验收", Version: "1.0.0", ProtocolVersion: 1, Image: os.Getenv("PACKAGE_IMAGE"), Capabilities: []string{"echo"}, Permissions: []string{"echo"}, Dependencies: []plugins.Dependency{}, ConfigSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`), Actions: []plugins.Action{{ID: "echo", Title: "回声", Permission: "echo", ControlID: "plugin.example-echo.echo", InputSchema: json.RawMessage(`{"type":"object","required":["message"],"properties":{"message":{"type":"string"}},"additionalProperties":false}`)}}, Reversible: true}
	file, err := writer.Create("manifest.json")
	if err != nil {
		return err
	}
	if err = json.NewEncoder(file).Encode(m); err != nil {
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	if err := os.MkdirAll("/tmp", 0700); err != nil {
		return err
	}
	root, err := os.MkdirTemp("", "plugin-import-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(root)
	store, err := sqlite.Open(ctx, filepath.Join(root, "state.sqlite"), root)
	if err != nil {
		return err
	}
	defer store.Close()
	runtime := application.NewRuntime(platform.Config{StateDir: root}, store)
	task, err := runtime.ImportPluginPackage(ctx, bytes.NewReader(archive.Bytes()))
	if err != nil {
		return err
	}
	if task.Status != "pending_confirmation" {
		return errors.New("导入未经过确认")
	}
	if _, err = runtime.ConfirmTask(ctx, task.ID); err != nil {
		return err
	}
	if _, err = runtime.RunWorkerOnce(ctx); err != nil {
		return err
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		return err
	}
	if len(state.PluginPackages) != 1 || state.PluginPackages[0]["id"] != "example-echo@1.0.0" {
		return errors.New("插件包导入未落地")
	}
	return nil
}
