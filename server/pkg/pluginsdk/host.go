package pluginsdk

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"time"
)

// HostClient 仅经本实例授权 socket 调用已声明的宿主能力。
type HostClient struct{ Socket, InstanceID, PluginID string }

func HostFromEnvironment() HostClient {
	return HostClient{os.Getenv("IQUOPS_HOST_SOCKET"), os.Getenv("IQUOPS_PLUGIN_INSTANCE"), os.Getenv("IQUOPS_PLUGIN_ID")}
}
func (h HostClient) Call(ctx context.Context, method, capability string, value Object) (Object, error) {
	id := RequestID(ctx)
	if id == "" {
		id = "host-" + time.Now().UTC().Format("20060102T150405.000000000")
	}
	raw, err := json.Marshal(Object{"jsonrpc": "2.0", "id": id, "method": method, "params": Object{"instanceId": h.InstanceID, "pluginId": h.PluginID, "capability": capability, "value": value}})
	if err != nil {
		return nil, err
	}
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", h.Socket)
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 10 * time.Second}
	req, err := http.NewRequestWithContext(ctx, "POST", "http://localhost/rpc", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	raw, err = io.ReadAll(io.LimitReader(response.Body, 1<<20+1))
	if err != nil || len(raw) > 1<<20 {
		return nil, errors.New("宿主响应过大")
	}
	var out struct {
		JSONRPC string `json:"jsonrpc"`
		ID      string `json:"id"`
		Result  Object `json:"result"`
		Error   *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if response.StatusCode != 200 || json.Unmarshal(raw, &out) != nil || out.JSONRPC != "2.0" || out.ID != id {
		return nil, errors.New("宿主响应无效")
	}
	if out.Error != nil {
		return nil, errors.New(out.Error.Message)
	}
	return out.Result, nil
}
