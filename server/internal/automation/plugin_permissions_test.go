package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
	"time"
)

func TestPluginPermissionsAreScopedAndRevocable(t *testing.T) {
	for _, command := range []string{"gateway_health", "gateway_routes", "gateway_route_save", "gateway_route_publish", "gateway_route_delete", "plugin_asset_read", "plugin_enable_package", "plugin_disable_package", "plugin_packages", "plugin_instances", "plugin_import", "plugin_remove_package", "plugin_install", "plugin_configure", "plugin_start", "plugin_stop", "plugin_upgrade", "plugin_uninstall", "plugin_invoke"} {
		client, err := makeClient("example", "插件运维", []Permission{{command, []string{"target_a"}, ModeGuide}, {command, []string{"target_b"}, ModeDirect}}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if !client.Permits(Call{GuideCommand, map[string]string{"action": command, "target": "target_a"}}) || client.Permits(Call{command, map[string]string{"target": "target_a"}}) || !client.Permits(Call{command, map[string]string{"target": "target_b"}}) || client.Permits(Call{command, map[string]string{"target": "target_c"}}) {
			t.Fatal("插件权限跨模式或越界", command)
		}
		if (Client{Permissions: legacyPermissions()}).Permits(Call{command, map[string]string{"target": "target_b"}}) {
			t.Fatal("升级自动授予新能力")
		}
		client.Permissions = nil
		if client.Permits(Call{command, map[string]string{"target": "target_b"}}) {
			t.Fatal("撤销后仍有权限")
		}
	}
}

func TestCertificateGuideAcceptsOnlyCertificateIdentity(t *testing.T) {
	for _, test := range []struct {
		arguments string
		valid     bool
	}{
		{`{"certificateId":"certificate_one"}`, true},
		{`{"certificateId":"certificate_one","force":true}`, false},
		{`{"certificateId":""}`, false},
		{`{"certificateId":1}`, false},
		{`[]`, false},
	} {
		call := Call{GuideCommand, map[string]string{"action": "plugin_invoke", "target": "server_one", "instance": "instance_one", "pluginAction": "request", "arguments": test.arguments}}
		_, err := call.Validate()
		if (err == nil) != test.valid {
			t.Fatalf("证书引导定位参数校验错误：%s %v", test.arguments, err)
		}
		client := Client{Permissions: []Permission{{"plugin_invoke", []string{"server_one"}, ModeGuide}}}
		if !client.Permits(call) {
			t.Fatal("原服务器的引导权限未保留")
		}
		call.Args["target"] = "server_two"
		if client.Permits(call) {
			t.Fatal("证书引导跨越获准服务器")
		}
	}
}

func TestPluginMCPGuideDirectRetryAndRevoke(t *testing.T) {
	s := testService(t)
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Servers = append(state.Servers, domain.Object{"id": "server_a"}, domain.Object{"id": "server_b"})
		for _, server := range []string{"server_a", "server_b"} {
			state.PluginInstances = append(state.PluginInstances, domain.Object{"id": server + "_failed", "serverId": server, "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "config": domain.Object{}, "status": "failed", "installationOperationId": "original", "failedInstallOperationId": "original"})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	client, token, err := s.grants.Add("插件权限测试", []Permission{{"plugin_install", []string{"server_a"}, ModeGuide}, {"plugin_install", []string{"server_b"}, ModeDirect}}, []Rule{{"plugin_install", "server_b"}})
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"plugin_install", map[string]string{"target": "server_a", "instance": "server_a_failed", "package": "iquops-tinyslb@1.0.0", "requestKey": "install-one"}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导执行了安装", code)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{GuideCommand, map[string]string{"action": "plugin_install", "target": "server_a", "instance": "server_a_failed", "package": "iquops-tinyslb@1.0.0"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || ticket.Confirm || !s.bridge.Begin(ticket.ID) || !s.bridge.Reply(ticket.ID, Response{Value: json.RawMessage(`{"located":true}`)}) {
		t.Fatal("引导未定位控件")
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	state, _ := s.runtime.Store.LoadState(t.Context())
	for _, task := range state.Tasks {
		if task.Action == "install_plugin" {
			t.Fatal("引导产生了写任务")
		}
	}
	call.Args["target"] = "server_b"
	call.Args["instance"] = "server_b_failed"
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, again := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, again) {
		t.Fatal("重试未返回同一 OperationRun", code, string(first), string(again))
	}
	state, _ = s.runtime.Store.LoadState(t.Context())
	count := 0
	for _, task := range state.Tasks {
		if task.Action == "install_plugin" {
			count++
			if task.Payload["instanceId"] != "server_b_failed" || task.Payload["retryInstallOperationId"] != "original" {
				t.Fatal("MCP 重试未保留原实例及安装失败来源")
			}
		}
	}
	if count != 1 {
		t.Fatal("重试重复排队", count)
	}
	call.Args["target"] = "server_c"
	if code, _ = request(s, "/call", token, call); code != 403 {
		t.Fatal("越界服务器未拒绝", code)
	}
	if code, _ = request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "server_b"
	if code, _ = request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍能重试", code)
	}
}

func TestPluginMCPRevokeCancelsPendingConfirmation(t *testing.T) {
	s := testService(t)
	client, token, err := s.grants.Add("待确认插件操作", []Permission{{"plugin_install", []string{"server_example"}, ModeDirect}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	s.bridge.lastPoll = time.Now()
	done := make(chan int, 1)
	go func() {
		code, _ := request(s, "/call", token, Call{"plugin_install", map[string]string{"target": "server_example", "package": "iquops-tinyslb@1.0.0", "requestKey": "pending"}})
		done <- code
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ticket := s.bridge.Next(ctx)
	if ticket == nil || !ticket.Confirm {
		t.Fatal("缺少直接操作确认")
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	if code := <-done; code != 403 || s.bridge.Active(ticket.ID) {
		t.Fatal("撤销后请求仍有效", code)
	}
}

func TestPluginTargetsNeverDefaultToAll(t *testing.T) {
	for _, name := range []string{"plugin_asset_read", "plugin_enable_package", "plugin_disable_package"} {
		for _, mode := range []string{ModeGuide, ModeDirect} {
			if _, err := makeClient("one", "示例", []Permission{{name, []string{}, mode}}, nil); err == nil {
				t.Fatal("未指定目标仍获得权限", name)
			}
		}
	}
}
