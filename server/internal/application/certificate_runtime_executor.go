package application

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"net"
	"strconv"
	"strings"
	"time"
)

// 证书校验同时需要远端命令与直连 TLS，因此要求客户端支持会话与拨号。
type certificateSSHClient interface {
	sshSessionClient
	DialContext(context.Context, string, string) (net.Conn, error)
}

func dialCertificateTLS(ctx context.Context, client certificateSSHClient, host string, port int) (*tls.Conn, error) {
	raw, err := client.DialContext(ctx, "tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return nil, err
	}
	conn := tls.Client(raw, certificateTLSConfig(host))
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	if err := conn.HandshakeContext(ctx); err != nil {
		_ = raw.Close()
		return nil, err
	}
	return conn, nil
}

func certificateTLSConfig(host string) *tls.Config {
	// 通过 SSH 连接网关本机端口，仍按真实域名、系统信任链和有效期执行标准校验。
	return &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host}
}

func certificateIssuerName(certificate *x509.Certificate) string {
	if len(certificate.Issuer.Organization) > 0 {
		return strings.TrimSpace(certificate.Issuer.Organization[0])
	}
	return strings.TrimSpace(certificate.Issuer.CommonName)
}
