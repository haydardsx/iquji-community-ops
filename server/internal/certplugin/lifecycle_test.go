package certplugin

import (
	"context"
	"encoding/json"
	"slices"
	"sync"
	"testing"
)

func TestReleaseBeforeRequestPersistsAcrossRestart(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	request := testRequest()
	if _, err = m.Release(context.Background(), request.OwnerID, request.ID); err != nil {
		t.Fatal(err)
	}
	m.Close()
	m, err = New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err = m.Request(request); err == nil || err.Error() != "CERTIFICATE_OWNER_RELEASED" {
		t.Fatal("延迟请求复活已释放资产", err)
	}
	if _, err = m.Release(context.Background(), request.OwnerID, request.ID); err != nil {
		t.Fatal("重复释放不幂等", err)
	}
	config := testConfig()
	config.Gateways = nil
	if err = m.Reconfigure(config); err != nil {
		t.Fatal("已释放记录不应阻挡入口配置回收", err)
	}
}

func TestDaemonConfigurePreservesApprovedRelayGateways(t *testing.T) {
	d, err := NewDaemon(context.Background(), t.TempDir(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	config := testConfig()
	if err = d.configure(config); err != nil {
		t.Fatal(err)
	}
	peer, err := NewRelay(t.TempDir(), nil)
	if err != nil {
		t.Fatal(err)
	}
	gateway := Gateway{ID: "gateway-peer", HTTPAddress: "peer.example.test:80", HTTPSAddress: "peer.example.test:443", RelayAddress: "peer:9181", RelayCertificatePEM: peer.identity.CertificatePEM}
	raw, _ := json.Marshal(gateway)
	if _, err = d.invoke(context.Background(), "certificate.add_gateway", raw); err != nil {
		t.Fatal(err)
	}
	request := testRequest()
	request.GatewayIDs = append(request.GatewayIDs, gateway.ID)
	if _, err = d.manager.Request(request); err != nil {
		t.Fatal(err)
	}
	config.Email = "changed@example.test"
	if err = d.configure(config); err != nil {
		t.Fatal("基础CA配置不应移除已批准入口", err)
	}
	if !slices.Contains(d.config.Gateways, gateway) {
		t.Fatal("重配置丢失relay入口")
	}
}

func TestClosedManagerCannotResumeSigningAfterOwnerLockReleased(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	if err = m.Close(); err != nil {
		t.Fatal(err)
	}
	replacement, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer replacement.Close()
	if _, err = m.Request(testRequest()); err == nil || err.Error() != "CERTIFICATE_PLUGIN_CLOSED" {
		t.Fatal("旧实例退出后仍可接受新声明", err)
	}
	if _, err = m.Ensure(context.Background(), testRequest()); err == nil || err.Error() != "CERTIFICATE_PLUGIN_CLOSED" {
		t.Fatal("旧实例退出后仍可签发", err)
	}
	if err = m.Reconfigure(testConfig()); err == nil || err.Error() != "CERTIFICATE_PLUGIN_CLOSED" {
		t.Fatal("旧实例退出后仍可重新配置", err)
	}
	if err = m.Close(); err != nil {
		t.Fatal("重复退出应幂等", err)
	}
}

func TestRequestAndReconfigureCannotPersistUnapprovedGateway(t *testing.T) {
	for range 20 {
		root := t.TempDir()
		m, err := New(root, testConfig(), &fakeBinder{})
		if err != nil {
			t.Fatal(err)
		}
		changed := testConfig()
		changed.Gateways = changed.Gateways[:1]
		var requestErr, configErr error
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); _, requestErr = m.Request(testRequest()) }()
		go func() { defer wg.Done(); configErr = m.Reconfigure(changed) }()
		wg.Wait()
		if requestErr == nil && configErr == nil {
			t.Fatal("移除网关与引用该网关的请求不能同时成功")
		}
		m.mu.RLock()
		config := m.config
		m.mu.RUnlock()
		if err = m.Close(); err != nil {
			t.Fatal(err)
		}
		restarted, err := New(root, config, &fakeBinder{})
		if err != nil {
			t.Fatal("并发操作留下无法重新启动的状态", err)
		}
		restarted.Close()
	}
}
