package certplugin

import (
	"context"
	"errors"
	"testing"
)

func TestHandoverStagingSurvivesRestartAndCommitsWholeBatch(t *testing.T) {
	root := t.TempDir()
	binder := &fakeBinder{}
	m, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	m.probeTLS = func(context.Context, Gateway, Binding) error { return nil }
	request := testRequest()
	material := testMaterial(t, "app.example.test")
	first, err := m.Adopt(t.Context(), Adoption{HandoverID: "operation-one", Request: request, CertificatePEM: string(material.CertificatePEM), KeyPEM: string(material.KeyPEM)})
	if err != nil || first.State != "valid" {
		t.Fatal(first, err)
	}
	if _, err = m.Request(request); err == nil || err.Error() != "CERTIFICATE_HANDOVER_PENDING" {
		t.Fatal("暂存材料不能触发订单", err)
	}
	if err = m.Close(); err != nil {
		t.Fatal(err)
	}
	m, err = New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err = m.Ensure(t.Context(), request); err == nil || err.Error() != "CERTIFICATE_HANDOVER_PENDING" {
		t.Fatal("重启后暂存保护丢失", err)
	}
	if err = m.ControlHandover(HandoverControl{ID: "operation-one", CertificateIDs: []string{request.ID, "missing"}}, true); err == nil {
		t.Fatal("未整批校验就提交")
	}
	if !m.records[request.ID].HandoverStaged {
		t.Fatal("失败提交改变暂存状态")
	}
	if err = m.ControlHandover(HandoverControl{ID: "operation-one", CertificateIDs: []string{request.ID}}, true); err != nil {
		t.Fatal(err)
	}
	if m.records[request.ID].HandoverStaged || m.Statuses()[0].Fingerprint != first.Fingerprint {
		t.Fatal("提交改变证书或未登记续期")
	}
	if err = m.ControlHandover(HandoverControl{ID: "operation-other", CertificateIDs: []string{request.ID}}, false); err == nil {
		t.Fatal("其他操作撤销了负责人")
	}
	if err = m.ControlHandover(HandoverControl{ID: "operation-one", CertificateIDs: []string{request.ID}}, false); err != nil {
		t.Fatal(err)
	}
	if len(m.Statuses()) != 0 {
		t.Fatal("回退仍保留续期负责人")
	}
	if err = m.ControlHandover(HandoverControl{ID: "operation-one", CertificateIDs: []string{request.ID}}, false); err != nil {
		t.Fatal("回退不幂等", err)
	}
}

func TestHandoverPreflightChecksResponderWithoutIssuing(t *testing.T) {
	config := testConfig()
	config.Email = "ops@example.invalid"
	config.Gateways = config.Gateways[:1]
	m, err := New(t.TempDir(), config, &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	request := testRequest()
	request.GatewayIDs = request.GatewayIDs[:1]
	calls := 0
	m.probeHTTP = func(_ context.Context, g Gateway, host, token, expected string) error {
		calls++
		if g.HTTPAddress != "127.0.0.1:9180" || host != "app.example.test" || m.challenges[host+"/"+token] != expected {
			return errors.New("invalid probe")
		}
		return nil
	}
	input := HandoverPreflight{BeforeSwitch: true, Requests: []Request{request}, Email: config.Email, DirectoryURL: config.DirectoryURL}
	if err = m.PreflightHandover(t.Context(), input); err != nil {
		t.Fatal(err)
	}
	if calls != 1 || len(m.records) != 0 || len(m.challenges) != 0 {
		t.Fatal("预检产生订单或残留 challenge")
	}
	input.Email = "other@example.invalid"
	if err = m.PreflightHandover(t.Context(), input); err == nil || calls != 1 {
		t.Fatal("未在探测前阻止账户改变", err)
	}
}
