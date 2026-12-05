package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"math/big"
	"os"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// 本地临时证书只验证真实 Traefik 的交付、SNI 与回退，不代替 ACME staging 验收。
func verifyCertificates(ctx context.Context, driver *gateway.TraefikDriver) error {
	const domain = "certificate.invalid"
	config := `{"http":{"routers":{"certificate-test":{"rule":"Host(` + "`certificate.invalid`" + `)","entryPoints":["websecure"],"service":"noop@internal","tls":{}}}}}`
	if err := os.WriteFile("/data/certificate-test.yml", []byte(config), 0600); err != nil {
		return err
	}
	first, err := testCertificate(domain)
	if err != nil {
		return err
	}
	if _, err = driver.BindCertificate(ctx, first); err != nil {
		return fmt.Errorf("首次证书交付: %w", err)
	}
	second, err := testCertificate(domain)
	if err != nil {
		return err
	}
	status, err := driver.BindCertificate(ctx, second)
	if err != nil {
		return fmt.Errorf("轮换证书交付: %w", err)
	}
	// 已撤销指纹不允许删除较新的证书。
	if err = driver.RemoveCertificate(ctx, domain, "0000000000000000000000000000000000000000000000000000000000000000"); err == nil {
		return fmt.Errorf("接受了过期证书修订删除")
	}
	if err = driver.RemoveCertificate(ctx, domain, status.Fingerprint); err != nil {
		return fmt.Errorf("证书撤销回读: %w", err)
	}
	return nil
}
func testCertificate(domain string) (gateway.CertificateBinding, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return gateway.CertificateBinding{}, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return gateway.CertificateBinding{}, err
	}
	template := &x509.Certificate{SerialNumber: serial, Subject: pkix.Name{CommonName: domain}, DNSNames: []string{domain}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return gateway.CertificateBinding{}, err
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return gateway.CertificateBinding{}, err
	}
	return gateway.CertificateBinding{Domain: domain, CertPEM: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})), KeyPEM: string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}))}, nil
}
