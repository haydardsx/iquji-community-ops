// Package pluginhost 执行受批准的实例能力，不提供通用命令、文件或 Docker 代理。
package pluginhost

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type Object = map[string]any
type Policy struct {
	Assets       map[string]Object        `json:"assets,omitempty"`
	InstanceID   string                   `json:"instanceId"`
	PluginID     string                   `json:"pluginId"`
	Permissions  []string                 `json:"permissions"`
	Capabilities []plugins.HostCapability `json:"capabilities"`
	Bindings     []plugins.HostBinding    `json:"bindings"`
	Secrets      map[string]string        `json:"secrets"`
	Resource     Object                   `json:"resource"`
}
type Host struct {
	PolicyPath, DataDir string
	DockerSocket        string
	DockerClient        *http.Client
	mu                  sync.Mutex
}
type Request struct {
	InstanceID string `json:"instanceId"`
	PluginID   string `json:"pluginId"`
	Capability string `json:"capability"`
	Value      Object `json:"value,omitempty"`
}

func (h *Host) Call(method string, input Request) (Object, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	raw, err := os.ReadFile(h.PolicyPath)
	if err != nil {
		return nil, errors.New("PLUGIN_HOST_POLICY_UNAVAILABLE")
	}
	var policy Policy
	if json.Unmarshal(raw, &policy) != nil || input.InstanceID != policy.InstanceID || input.PluginID != policy.PluginID {
		return nil, errors.New("PLUGIN_HOST_IDENTITY_DENIED")
	}
	var capability plugins.HostCapability
	for _, c := range policy.Capabilities {
		if c.Name == input.Capability {
			capability = c
		}
	}
	if capability.Name == "" || !slices.Contains(policy.Permissions, capability.Permission) {
		return nil, errors.New("PLUGIN_HOST_PERMISSION_DENIED")
	}
	var binding *plugins.HostBinding
	for _, b := range policy.Bindings {
		if b.Name == capability.Name {
			copy := b
			binding = &copy
		}
	}
	if binding == nil {
		return nil, errors.New("PLUGIN_HOST_BINDING_DENIED")
	}
	switch method {
	case "host.asset.read":
		if capability.Kind != "asset-read" || len(input.Value) != 0 {
			break
		}
		asset := policy.Assets[binding.Name]
		if asset == nil || asset["id"] != binding.AssetID {
			break
		}
		return Object{"assetKind": binding.AssetKind, "asset": asset}, nil
	case "host.secret.read":
		if capability.Kind != "secret-read" {
			break
		}
		value, ok := policy.Secrets[binding.SecretRef]
		if !ok {
			break
		}
		return Object{"secretRef": binding.SecretRef, "value": value}, nil
	case "host.instance.query":
		if capability.Kind != "instance-query" {
			break
		}
		return h.instanceStatus(policy)
	case "host.configuration.read":
		if capability.Kind != "configuration" {
			break
		}
		raw, err = os.ReadFile(filepath.Join(h.DataDir, capability.Name+".json"))
		if os.IsNotExist(err) {
			return Object{"value": Object{}}, nil
		}
		if err != nil {
			return nil, err
		}
		var value Object
		if json.Unmarshal(raw, &value) != nil {
			return nil, errors.New("PLUGIN_HOST_CONFIG_INVALID")
		}
		return Object{"value": value}, nil
	case "host.configuration.write":
		if capability.Kind != "configuration" || !plugins.ValidID(capability.Name) {
			break
		}
		if err = plugins.ValidateValue(capability.Schema, input.Value); err != nil {
			return nil, err
		}
		raw, err = json.Marshal(input.Value)
		if err != nil || len(raw) > 65536 {
			return nil, errors.New("PLUGIN_HOST_CONFIG_TOO_LARGE")
		}
		if err = os.MkdirAll(h.DataDir, 0700); err != nil {
			return nil, err
		}
		file, err := os.CreateTemp(h.DataDir, ".config-")
		if err != nil {
			return nil, err
		}
		defer os.Remove(file.Name())
		if _, err = file.Write(raw); err == nil {
			err = file.Sync()
		}
		closeErr := file.Close()
		if err != nil {
			return nil, err
		}
		if closeErr != nil {
			return nil, closeErr
		}
		if err = os.Rename(file.Name(), filepath.Join(h.DataDir, capability.Name+".json")); err != nil {
			return nil, err
		}
		return Object{"saved": true}, nil
	}
	return nil, errors.New("PLUGIN_HOST_METHOD_DENIED")
}
func (h *Host) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.URL.Path != "/rpc" {
		http.NotFound(w, r)
		return
	}
	var req struct {
		JSONRPC string  `json:"jsonrpc"`
		ID      string  `json:"id"`
		Method  string  `json:"method"`
		Params  Request `json:"params"`
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 131073))
	if err != nil || len(raw) > 131072 {
		http.Error(w, "请求过大", 413)
		return
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&req) != nil || d.Decode(new(any)) != io.EOF || req.JSONRPC != "2.0" || req.ID == "" {
		http.Error(w, "请求无效", 400)
		return
	}
	out, err := h.Call(req.Method, req.Params)
	response := Object{"jsonrpc": "2.0", "id": req.ID}
	if err != nil {
		response["error"] = Object{"code": -32000, "message": err.Error()}
	} else {
		response["result"] = out
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(response)
}
