package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

func TestPublisherRPC(t *testing.T) {
	dir := t.TempDir()
	p, err := load(dir)
	if err != nil {
		t.Fatal(err)
	}
	assetID := "asset_one"
	host := func(_ context.Context, method, capability string, value object) (object, error) {
		if len(value) != 0 {
			t.Fatal("宿主调用不得自选资源")
		}
		switch {
		case method == "host.asset.read" && capability == "origin":
			return object{"assetKind": "application", "asset": object{"id": assetID}}, nil
		case method == "host.instance.query" && capability == "service":
			return object{"instanceId": "instance", "serverId": "server_one", "serviceName": "示例发布器"}, nil
		}
		return nil, errors.New("未声明能力")
	}
	p.call = host
	srv := &pluginsdk.Server{ID: "example-publisher", Version: "1.0.0", Handler: p}
	call := func(id, method string, params object, ok bool) object {
		t.Helper()
		raw, err := json.Marshal(object{"jsonrpc": "2.0", "id": id, "method": "plugin." + method, "params": params})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/rpc", bytes.NewReader(raw)))
		var response object
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || response["id"] != id || (response["error"] == nil) != ok {
			t.Fatalf("RPC 返回不符 %s %s", method, w.Body.String())
		}
		result, _ := response["result"].(object)
		return result
	}
	if call("handshake", "handshake", object{}, true)["id"] != "example-publisher" {
		t.Fatal("握手身份不符")
	}
	params := object{"config": object{}, "permissions": []string{"application-read", "publish", "resources-read"}}
	call("grant", "configure", params, true)
	args := object{"applicationId": "asset_one", "deploymentId": "dep_one", "name": "示例发布"}
	publish := object{"action": "publish", "arguments": args}
	call("stopped", "invoke", publish, false)
	call("start", "start", object{}, true)
	call("publish", "invoke", publish, true)
	call("publish", "invoke", publish, true)
	reloaded, err := load(dir)
	if err != nil || len(reloaded.Releases) != 1 || reloaded.Releases[0].RequestID != "publish" {
		t.Fatal("重试未保留原幂等身份", err)
	}
	reloaded.call, srv.Handler = host, reloaded
	call("resume", "invoke", publish, true)
	if len(reloaded.Releases) != 1 {
		t.Fatal("恢复产生了重复发布")
	}
	args["name"] = "另一发布"
	call("resume", "invoke", publish, false)
	args["name"], args["deploymentId"] = "示例发布", "dep_two"
	call("publish", "invoke", publish, false)
	assetID = "other"
	call("wrong-asset", "invoke", publish, false)
	summary := object{"action": "resources", "arguments": object{}}
	card := call("summary", "invoke", summary, true)
	if card["target"].(object)["instanceId"] != "instance" || card["metric"].(object)["value"] != "1" ||
		card["resources"].([]any)[0].(object)["serverId"] != "server_one" {
		t.Fatal("首页卡片未使用实例范围")
	}
	assetID = "asset_one"
	params["permissions"] = []string{"publish"}
	call("revoke", "configure", params, true)
	call("no-read", "invoke", publish, false)
	call("no-summary", "invoke", summary, false)
	call("stop", "stop", object{}, true)
}

func TestNetworkTotals(t *testing.T) {
	if _, _, ok := networkTotals(""); ok {
		t.Fatal("缺少采样时不能展示数值")
	}
	if _, _, ok := networkTotals("eth0: 1"); ok {
		t.Fatal("截断的采样应标记为未知")
	}
	rx, tx, ok := networkTotals("lo: 99 0 0 0 0 0 0 0 99 0 0 0 0 0 0 0\neth0: 12 1 0 0 0 0 0 0 42 1 0 0 0 0 0 0")
	if !ok || rx != 12 || tx != 42 {
		t.Fatal("实例流量错误")
	}
}
