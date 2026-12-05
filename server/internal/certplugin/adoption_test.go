package certplugin

import (
	"context"
	"errors"
	"testing"
)

type adoptionBinder struct {
	restored map[string]Binding
	succeed  bool
}

func (b *adoptionBinder) Bind(_ context.Context, g Gateway, _ Binding) error {
	if g.ID == "gateway-b" && !b.succeed {
		return errors.New("failure")
	}
	return nil
}
func (b *adoptionBinder) Restore(_ context.Context, g Gateway, value Binding) error {
	b.restored[g.ID] = value
	return nil
}

func TestAdoptionRestoresEachIngressOriginalMaterial(t *testing.T) {
	binder := &adoptionBinder{restored: map[string]Binding{}}
	root := t.TempDir()
	manager, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	first, second := testMaterial(t, "app.example.test"), testMaterial(t, "app.example.test")
	_, err = manager.Adopt(context.Background(), Adoption{Request: testRequest(), CertificatePEM: string(first.CertificatePEM), KeyPEM: string(first.KeyPEM), PreviousGateways: map[string]Material{"gateway-a": first, "gateway-b": second}})
	if err == nil || err.Error() != "CERTIFICATE_DISTRIBUTION_FAILED" {
		t.Fatal(err)
	}
	if string(binder.restored["gateway-a"].CertificatePEM) != string(first.CertificatePEM) || string(binder.restored["gateway-b"].CertificatePEM) != string(second.CertificatePEM) {
		t.Fatal("接管失败未保留各入口不同的旧证书")
	}
	manager.Close()
	manager, err = New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer manager.Close()
	current := manager.records[testRequest().ID]
	if err = manager.commitBindings(context.Background(), current, testMaterial(t, "app.example.test")); err == nil {
		t.Fatal("预期再次分发失败")
	}
	if string(binder.restored["gateway-b"].CertificatePEM) != string(second.CertificatePEM) {
		t.Fatal("重启后的重试丢失第二入口原有材料")
	}
	binder.succeed = true
	manager.probeTLS = func(context.Context, Gateway, Binding) error { return nil }
	if err = manager.commitBindings(context.Background(), current, testMaterial(t, "app.example.test")); err != nil {
		t.Fatal(err)
	}
	if len(current.PreviousGateways) != 0 {
		t.Fatal("成功接管后应以新材料作为后续续期的回退基线")
	}
}
