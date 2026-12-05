package gateway

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net"
	"os"
	"path/filepath"
	"time"
)

func (d *TraefikDriver) BindCertificate(ctx context.Context, b CertificateBinding) (CertificateStatus, error) {
	if !validDomain(b.Domain) {
		return CertificateStatus{}, errors.New("GATEWAY_DOMAIN_INVALID")
	}
	pair, err := tls.X509KeyPair([]byte(b.CertPEM), []byte(b.KeyPEM))
	if err != nil || len(pair.Certificate) == 0 {
		return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_INVALID")
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil || leaf.VerifyHostname(b.Domain) != nil || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) {
		return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_INVALID")
	}
	sum := sha256.Sum256(pair.Certificate[0])
	fingerprint := hex.EncodeToString(sum[:])
	dir := filepath.Join(d.CertificateDir, marker(b.Domain))
	certFile := filepath.Join(dir, fingerprint+".crt")
	keyFile := filepath.Join(dir, fingerprint+".key")
	if err = atomicFile(certFile, []byte(b.CertPEM), 0600); err != nil {
		return CertificateStatus{}, err
	}
	if err = atomicFile(keyFile, []byte(b.KeyPEM), 0600); err != nil {
		return CertificateStatus{}, err
	}
	config, _ := json.Marshal(object{"tls": object{"certificates": []object{{"certFile": certFile, "keyFile": keyFile}}}})
	path := filepath.Join(d.DynamicDir, "certificate-"+marker(b.Domain)+".yml")
	previous, readErr := os.ReadFile(path)
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		return CertificateStatus{}, readErr
	}
	if err = atomicFile(path, config, 0600); err != nil {
		return CertificateStatus{}, err
	}
	err = d.verifyCertificate(ctx, b.Domain, fingerprint)
	if err != nil {
		if readErr == nil {
			if rollback := atomicFile(path, previous, 0600); rollback != nil {
				return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_ROLLBACK_FAILED")
			}
		} else {
			if rollback := os.Remove(path); rollback != nil && !errors.Is(rollback, os.ErrNotExist) {
				return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_ROLLBACK_FAILED")
			}
		}
		if readErr != nil {
			restore, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
			defer cancel()
			if d.verifyCertificateRemoved(restore, b.Domain, fingerprint) != nil {
				return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_ROLLBACK_FAILED")
			}
		}
		if readErr == nil {
			old, oldErr := certificateConfigFingerprint(previous)
			if oldErr != nil {
				return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_ROLLBACK_FAILED")
			}
			restore, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
			defer cancel()
			if d.verifyCertificate(restore, b.Domain, old) != nil {
				return CertificateStatus{}, errors.New("GATEWAY_CERTIFICATE_ROLLBACK_FAILED")
			}
		}
		return CertificateStatus{}, err
	}
	return CertificateStatus{Domain: b.Domain, Fingerprint: fingerprint, ExpiresAt: leaf.NotAfter.UTC()}, nil
}

// 安装核验固定刚交付的叶证书指纹，同时校验域名和有效期；支持 ACME staging 证书。
func (d *TraefikDriver) verifyCertificate(ctx context.Context, host, fingerprint string) error {
	return retry(ctx, func() error {
		address := d.HTTPSAddress
		if address == "" {
			address = "127.0.0.1:443"
		}
		dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 3 * time.Second}, Config: pinnedCertificateTLS(host, fingerprint)}
		connection, err := dialer.DialContext(ctx, "tcp", address)
		if err != nil {
			return errors.New("GATEWAY_CERTIFICATE_NOT_LOADED")
		}
		return connection.Close()
	})
}
func pinnedCertificateTLS(host, fingerprint string) *tls.Config {
	return &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host, InsecureSkipVerify: true, VerifyConnection: func(state tls.ConnectionState) error {
		if len(state.PeerCertificates) == 0 {
			return errors.New("GATEWAY_CERTIFICATE_NOT_LOADED")
		}
		leaf := state.PeerCertificates[0]
		sum := sha256.Sum256(leaf.Raw)
		if hex.EncodeToString(sum[:]) != fingerprint || leaf.VerifyHostname(host) != nil || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) {
			return errors.New("GATEWAY_CERTIFICATE_NOT_LOADED")
		}
		return nil
	}}
}

func (d *TraefikDriver) verifyCertificateRemoved(ctx context.Context, host, fingerprint string) error {
	return retry(ctx, func() error {
		address := d.HTTPSAddress
		if address == "" {
			address = "127.0.0.1:443"
		}
		// 撤销后 Traefik 可回退默认证书；只确认本次交付的指纹已不再提供。
		config := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host, InsecureSkipVerify: true, VerifyConnection: func(state tls.ConnectionState) error {
			if len(state.PeerCertificates) == 0 {
				return errors.New("GATEWAY_CERTIFICATE_REMOVAL_NOT_VERIFIED")
			}
			sum := sha256.Sum256(state.PeerCertificates[0].Raw)
			if hex.EncodeToString(sum[:]) == fingerprint {
				return errors.New("GATEWAY_CERTIFICATE_REMOVAL_NOT_VERIFIED")
			}
			return nil
		}}
		connection, err := (&tls.Dialer{NetDialer: &net.Dialer{Timeout: 3 * time.Second}, Config: config}).DialContext(ctx, "tcp", address)
		if err != nil {
			return errors.New("GATEWAY_CERTIFICATE_REMOVAL_NOT_VERIFIED")
		}
		return connection.Close()
	})
}

func certificateConfigFingerprint(raw []byte) (string, error) {
	var config struct {
		TLS struct{ Certificates []struct{ CertFile string } }
	}
	if json.Unmarshal(raw, &config) != nil || len(config.TLS.Certificates) != 1 {
		return "", errors.New("GATEWAY_CERTIFICATE_STATE_INVALID")
	}
	data, err := os.ReadFile(config.TLS.Certificates[0].CertFile)
	if err != nil {
		return "", err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return "", errors.New("GATEWAY_CERTIFICATE_STATE_INVALID")
	}
	sum := sha256.Sum256(block.Bytes)
	return hex.EncodeToString(sum[:]), nil
}

// RemoveCertificate 仅允许按指纹撤销本次已交付绑定，不影响并发续期或其他证书。
func (d *TraefikDriver) RemoveCertificate(ctx context.Context, domain, fingerprint string) error {
	if !validDomain(domain) || len(fingerprint) != 64 {
		return errors.New("GATEWAY_CERTIFICATE_INVALID")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	file := filepath.Join(d.DynamicDir, "certificate-"+marker(domain)+".yml")
	raw, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return d.verifyCertificateRemoved(ctx, domain, fingerprint)
	}
	if err != nil {
		return err
	}
	current, err := certificateConfigFingerprint(raw)
	if err != nil {
		return err
	}
	if current != fingerprint {
		return errors.New("GATEWAY_CERTIFICATE_REVISION_CONFLICT")
	}
	if err := os.Remove(file); err != nil {
		return err
	}
	return d.verifyCertificateRemoved(ctx, domain, fingerprint)
}
