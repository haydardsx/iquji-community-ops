package application

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 独立网关只消费已分发的证书，不在启动穿透时改变签发负责人或秘密材料。
func frpGatewayCertificates(state domain.State, serverID, gatewayID string, mappings []domain.FrpTunnelMapping) (map[string]string, error) {
	result := map[string]string{}
	gatewayID = domain.FrpGatewayServerID(serverID, gatewayID, mappings)
	if gatewayID == "" || gatewayID == serverID {
		return result, nil
	}
	for _, mapping := range mappings {
		if mapping.PublicDomain == "" || frpMappingPublicScheme(mapping) != "https" {
			continue
		}
		asset := findObjectBy(state.Domains, "name", mapping.PublicDomain)
		cert := findObject(state.Certificates, stringValue(asset["certificateId"]))
		expiry, err := time.Parse(time.RFC3339, stringValue(cert["expiresAt"]))
		fingerprint := strings.ToLower(stringValue(cert["fingerprint"]))
		decoded, fingerprintErr := hex.DecodeString(fingerprint)
		if cert["status"] != "valid" || err != nil || !expiry.After(time.Now()) || fingerprintErr != nil || len(decoded) != sha256.Size || stringValue(cert["signingReleasedAt"]) != "" {
			return nil, errors.New("FRP_GATEWAY_CERTIFICATE_NOT_READY")
		}
		leaf := x509.Certificate{DNSNames: objectStringSlice(cert["domains"])}
		resolver := findObject(state.Resolvers, stringValue(cert["resolverId"]))
		ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
		if leaf.VerifyHostname(mapping.PublicDomain) != nil || !containsString(objectStringSlice(ingress["serverIds"]), gatewayID) {
			return nil, errors.New("FRP_GATEWAY_CERTIFICATE_MISMATCH")
		}
		result[mapping.PublicDomain] = fingerprint
	}
	return result, nil
}

func verifyFrpGatewayCertificate(host, fingerprint string, leaf *x509.Certificate) error {
	if leaf == nil || leaf.VerifyHostname(host) != nil || time.Now().Before(leaf.NotBefore) || !time.Now().Before(leaf.NotAfter) {
		return errors.New("FRP_GATEWAY_CERTIFICATE_MISMATCH")
	}
	sum := sha256.Sum256(leaf.Raw)
	if !strings.EqualFold(hex.EncodeToString(sum[:]), fingerprint) {
		return errors.New("FRP_GATEWAY_CERTIFICATE_MISMATCH")
	}
	return nil
}

func verifyFrpGatewayCertificates(ctx context.Context, input FrpTunnelExecutionInput, public bool) error {
	for host, fingerprint := range input.GatewayCertificates {
		address := serverPublicHost(frpExecutionGateway(input))
		if public {
			address = host
		}
		port := traefikExternalPort(frpExecutionGateway(input), "https", input.TraefikHTTPPort, input.TraefikHTTPSPort)
		config := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host,
			// 使用已批准证书资产的 SHA-256 身份，并独立核验域名与有效期，兼容 ACME staging。
			InsecureSkipVerify: true, VerifyConnection: func(state tls.ConnectionState) error {
				if len(state.PeerCertificates) == 0 {
					return errors.New("FRP_GATEWAY_CERTIFICATE_NOT_READY")
				}
				return verifyFrpGatewayCertificate(host, fingerprint, state.PeerCertificates[0])
			}}
		dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 5 * time.Second}, Config: config}
		connection, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(address, strconv.Itoa(port)))
		if err != nil {
			return errors.New("FRP_GATEWAY_CERTIFICATE_MISMATCH")
		}
		_ = connection.Close()
	}
	return nil
}
