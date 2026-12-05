package certplugin

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

const ProtocolVersion = 1
const ChallengePrefix = "/.well-known/acme-challenge/"

type Gateway struct {
	ID                  string `json:"id"`
	Socket              string `json:"socket"`
	HTTPAddress         string `json:"httpAddress"`
	HTTPSAddress        string `json:"httpsAddress"`
	RelayAddress        string `json:"relayAddress,omitempty"`
	RelayCertificatePEM string `json:"relayCertificatePEM,omitempty"`
}

type Config struct {
	Provider      string          `json:"provider,omitempty"`
	EABEnabled    bool            `json:"eabEnabled,omitempty"`
	EAB           *EABCredentials `json:"-"`
	OwnerID       string          `json:"ownerId"`
	DirectoryURL  string          `json:"directoryUrl"`
	Email         string          `json:"email"`
	TermsAccepted bool            `json:"termsAccepted"`
	Gateways      []Gateway       `json:"gateways"`
}

type Request struct {
	ID            string   `json:"id"`
	OwnerID       string   `json:"ownerId"`
	Domains       []string `json:"domains"`
	GatewayIDs    []string `json:"gatewayIds"`
	ChallengeType string   `json:"challengeType"`
}

// Status 仅包含运行元数据；证书正文、账户密钥及私钥不得进入 RPC 响应。
type Status struct {
	ID          string    `json:"id"`
	OwnerID     string    `json:"ownerId"`
	Domains     []string  `json:"domains"`
	GatewayIDs  []string  `json:"gatewayIds"`
	State       string    `json:"state"`
	Provider    string    `json:"provider,omitempty"`
	Fingerprint string    `json:"fingerprint,omitempty"`
	ExpiresAt   time.Time `json:"expiresAt,omitempty"`
	LastAttempt time.Time `json:"lastAttempt,omitempty"`
	NextAttempt time.Time `json:"nextAttempt,omitempty"`
	ErrorCode   string    `json:"errorCode,omitempty"`
}

type Material struct {
	CertificatePEM []byte `json:"certificatePEM,omitempty"`
	KeyPEM         []byte `json:"keyPEM,omitempty"`
}

type material = Material

type record struct {
	HandoverID       string              `json:"handoverId,omitempty"`
	HandoverStaged   bool                `json:"handoverStaged,omitempty"`
	PreviousGateways map[string]material `json:"previousGateways,omitempty"`
	Request          Request             `json:"request"`
	Status           Status              `json:"status"`
	Current          material            `json:"current"`
	OrderDirectory   string              `json:"orderDirectory,omitempty"`
	OrderURL         string              `json:"orderUrl,omitempty"`
	OrderKey         []byte              `json:"orderKey,omitempty"`
	Candidate        material            `json:"candidate"`
	Previous         material            `json:"previous"`
	Binding          bool                `json:"binding,omitempty"`
}

type Binding struct {
	RollbackFingerprint string
	ID                  string
	Domains             []string
	CertificatePEM      []byte
	KeyPEM              []byte
}

// Binder 的回滚必须恢复整张证书在目标网关上的上一修订。
type Binder interface {
	Bind(context.Context, Gateway, Binding) error
	Restore(context.Context, Gateway, Binding) error
}

var validID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$`)
var validLabel = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)

func (m *Manager) validateRequestOwnership(request Request) error {
	for id, record := range m.records {
		if id == request.ID || record.Status.State == "released" {
			continue
		}
		for _, host := range request.Domains {
			if slices.Contains(record.Request.Domains, host) {
				return errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
			}
		}
	}
	return nil
}

func (c Config) Validate() error {
	u, err := url.Parse(c.DirectoryURL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || !validID.MatchString(c.OwnerID) {
		return errors.New("CERTIFICATE_PLUGIN_CONFIG_INVALID")
	}
	seen := map[string]bool{}
	for _, g := range c.Gateways {
		if !validID.MatchString(g.ID) || seen[g.ID] || (g.RelayAddress == "" && !strings.HasPrefix(g.Socket, "/")) {
			return errors.New("CERTIFICATE_GATEWAY_INVALID")
		}
		if g.RelayAddress != "" {
			if err := validateRelayTarget(g); err != nil {
				return err
			}
		}
		seen[g.ID] = true
		for _, addr := range []string{g.HTTPAddress, g.HTTPSAddress} {
			if _, _, err := net.SplitHostPort(addr); err != nil {
				return errors.New("CERTIFICATE_GATEWAY_INVALID")
			}
		}
	}
	return nil
}

func (c Config) validateRequest(r Request) error {
	if r.ChallengeType != "http-01" {
		return errors.New("CERTIFICATE_CHALLENGE_NOT_IMPLEMENTED")
	}
	if r.OwnerID != c.OwnerID {
		return errors.New("CERTIFICATE_OWNER_MISMATCH")
	}
	if !validID.MatchString(r.ID) || len(r.Domains) == 0 || len(r.Domains) > 100 || len(r.GatewayIDs) == 0 {
		return errors.New("CERTIFICATE_REQUEST_INVALID")
	}
	seen := map[string]bool{}
	for _, domain := range r.Domains {
		if domain != strings.ToLower(domain) || len(domain) > 253 || !strings.Contains(domain, ".") || seen[domain] {
			return errors.New("CERTIFICATE_DOMAIN_INVALID")
		}
		for _, label := range strings.Split(domain, ".") {
			if !validLabel.MatchString(label) {
				return errors.New("CERTIFICATE_DOMAIN_INVALID")
			}
		}
		seen[domain] = true
	}
	seen = map[string]bool{}
	for _, id := range r.GatewayIDs {
		if seen[id] || !slices.ContainsFunc(c.Gateways, func(g Gateway) bool { return g.ID == id }) {
			return errors.New("CERTIFICATE_GATEWAY_INVALID")
		}
		seen[id] = true
	}
	return nil
}

func validateMaterial(value material, domains []string, now time.Time) (*x509.Certificate, error) {
	pair, err := tls.X509KeyPair(value.CertificatePEM, value.KeyPEM)
	if err != nil || len(pair.Certificate) == 0 {
		return nil, errors.New("CERTIFICATE_MATERIAL_INVALID")
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, errors.New("CERTIFICATE_MATERIAL_INVALID")
	}
	if !leaf.NotAfter.After(now) || leaf.NotBefore.After(now.Add(time.Minute)) {
		return nil, errors.New("CERTIFICATE_VALIDITY_INVALID")
	}
	for _, domain := range domains {
		if leaf.VerifyHostname(domain) != nil {
			return nil, errors.New("CERTIFICATE_DOMAIN_MISMATCH")
		}
	}
	return leaf, nil
}
