package gateway

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func certificateMaterial(t *testing.T, host string) (CertificateBinding, tls.Certificate) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	tpl := &x509.Certificate{SerialNumber: big.NewInt(now.UnixNano()), Subject: pkix.Name{CommonName: host}, DNSNames: []string{host}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	b := CertificateBinding{Domain: host, CertPEM: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})), KeyPEM: string(pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: raw}))}
	pair, err := tls.X509KeyPair([]byte(b.CertPEM), []byte(b.KeyPEM))
	if err != nil {
		t.Fatal(err)
	}
	return b, pair
}
func TestCertificateBindingVerifiesSNIAndFingerprintAndRollsBack(t *testing.T) {
	binding, pair := certificateMaterial(t, "app.example.com")
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	var serving atomic.Pointer[tls.Certificate]
	serving.Store(&pair)
	server.TLS = &tls.Config{GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return serving.Load(), nil }, MinVersion: tls.VersionTLS12}
	server.StartTLS()
	defer server.Close()
	driver := &TraefikDriver{DynamicDir: t.TempDir(), CertificateDir: t.TempDir(), HTTPSAddress: server.Listener.Addr().String()}
	status, err := driver.BindCertificate(context.Background(), binding)
	if err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(driver.CertificateDir, marker(binding.Domain), status.Fingerprint+".key")
	info, err := os.Stat(keyPath)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("私钥权限不正确")
	}
	response, clientErr := driver.client(binding.Domain, true).Get("https://" + binding.Domain + "/")
	if clientErr != nil {
		t.Fatalf("已绑定 staging 证书应按指纹核验: %v", clientErr)
	}
	_ = response.Body.Close()
	replacement, replacementPair := certificateMaterial(t, binding.Domain)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if _, err = driver.BindCertificate(ctx, replacement); err == nil {
		t.Fatal("未实际提供的新证书不应成功")
	}
	path := filepath.Join(driver.DynamicDir, "certificate-"+marker(binding.Domain)+".yml")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	fingerprint, err := certificateConfigFingerprint(raw)
	if err != nil || fingerprint != status.Fingerprint {
		t.Fatal("证书失败未恢复旧绑定")
	}
	if err = driver.RemoveCertificate(context.Background(), binding.Domain, string(make([]byte, 64))); err == nil {
		t.Fatal("过期撤销应失败")
	}
	serving.Store(&replacementPair)
	if err = driver.RemoveCertificate(context.Background(), binding.Domain, status.Fingerprint); err != nil {
		t.Fatal(err)
	}
}
