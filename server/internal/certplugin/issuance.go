package certplugin

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"golang.org/x/crypto/acme"
)

func (m *Manager) issue(ctx context.Context, r *record) error {
	if !m.config.TermsAccepted {
		return errors.New("CERTIFICATE_TERMS_REQUIRED")
	}
	if err := m.registerAccount(ctx); err != nil {
		return err
	}
	var err error
	var order *acme.Order
	if r.OrderURL != "" && (r.OrderDirectory == "" || r.OrderDirectory == m.config.DirectoryURL) {
		order, err = m.client.GetOrder(ctx, r.OrderURL)
		if err != nil {
			return err
		}
		if order.Status == acme.StatusInvalid || !order.Expires.IsZero() && !order.Expires.After(m.now()) {
			order = nil
		}
	}
	if order == nil {
		_, key, err := newKey()
		if err != nil {
			return err
		}
		order, err = m.client.AuthorizeOrder(ctx, acme.DomainIDs(r.Request.Domains...))
		if err != nil {
			return err
		}
		m.mu.Lock()
		r.OrderURL = order.URI
		r.OrderDirectory = m.config.DirectoryURL
		r.OrderKey = key
		err = m.saveLocked()
		m.mu.Unlock()
		if err != nil {
			return err
		}
	}
	defer m.removeChallenges(r.Request.Domains)
	for _, uri := range order.AuthzURLs {
		authorization, err := m.client.GetAuthorization(ctx, uri)
		if err != nil {
			return err
		}
		if authorization.Status == acme.StatusValid {
			continue
		}
		var challenge *acme.Challenge
		for _, candidate := range authorization.Challenges {
			if candidate.Type == "http-01" {
				challenge = candidate
				break
			}
		}
		if challenge == nil {
			return errors.New("CERTIFICATE_HTTP01_UNAVAILABLE")
		}
		response, err := m.client.HTTP01ChallengeResponse(challenge.Token)
		if err != nil {
			return err
		}
		host := authorization.Identifier.Value
		m.mu.Lock()
		m.challenges[host+"/"+challenge.Token] = response
		m.mu.Unlock()
		for _, target := range m.gateways(r.Request) {
			if target.RelayAddress != "" {
				if m.relay == nil {
					return errors.New("CERTIFICATE_RELAY_UNAVAILABLE")
				}
				call := relayCall{CertificateID: r.Request.ID, Domain: host, Token: challenge.Token, Value: response}
				if err = m.relay.Call(ctx, target, "/challenge", call); err != nil {
					return err
				}
				defer func() {
					cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
					defer cancel()
					_ = m.relay.Call(cleanup, target, "/clear-challenge", call)
				}()
			}
		}
		// 先逐入口核对完全相同的挑战正文，再允许 CA 开始验证。
		for _, g := range m.gateways(r.Request) {
			if err = m.probeHTTP(ctx, g, host, challenge.Token, response); err != nil {
				return err
			}
		}
		if _, err = m.client.Accept(ctx, challenge); err != nil {
			return err
		}
		if _, err = m.client.WaitAuthorization(ctx, uri); err != nil {
			return err
		}
	}
	order, err = m.client.WaitOrder(ctx, order.URI)
	if err != nil {
		return err
	}
	key, err := parseKey(r.OrderKey)
	if err != nil {
		return err
	}
	var chain [][]byte
	if order.Status == acme.StatusValid && order.CertURL != "" {
		chain, err = m.client.FetchCert(ctx, order.CertURL, true)
	} else {
		csr, csrErr := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{DNSNames: r.Request.Domains}, key)
		if csrErr != nil {
			return csrErr
		}
		chain, _, err = m.client.CreateOrderCert(ctx, order.FinalizeURL, csr, true)
	}
	if err != nil {
		return err
	}
	certPEM := []byte{}
	for _, der := range chain {
		certPEM = append(certPEM, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})...)
	}
	return m.commitBindings(ctx, r, material{CertificatePEM: certPEM, KeyPEM: r.OrderKey})
}

func (m *Manager) removeChallenges(domains []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for key := range m.challenges {
		for _, domain := range domains {
			if strings.HasPrefix(key, domain+"/") {
				delete(m.challenges, key)
			}
		}
	}
}

// ChallengeHandler 不包含管理动作，仅按准确 Host 和 token 返回临时挑战。
func (m *Manager) ChallengeHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			w.WriteHeader(http.StatusOK)
			return
		}
		if r.Method != http.MethodGet || !strings.HasPrefix(r.URL.Path, ChallengePrefix) {
			http.NotFound(w, r)
			return
		}
		token := strings.TrimPrefix(r.URL.Path, ChallengePrefix)
		if token == "" || strings.Contains(token, "/") {
			http.NotFound(w, r)
			return
		}
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.ToLower(host)
		m.mu.RLock()
		body, ok := m.challenges[host+"/"+token]
		m.mu.RUnlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/plain")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, body)
	})
}

func probeChallenge(ctx context.Context, g Gateway, host, token, expected string) error {
	transport := &http.Transport{Proxy: nil, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "tcp", g.HTTPAddress)
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+host+ChallengePrefix+token, nil)
	if err != nil {
		return err
	}
	response, err := client.Do(request)
	if err != nil {
		return errors.New("CERTIFICATE_CHALLENGE_UNREACHABLE")
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil || response.StatusCode != http.StatusOK || string(body) != expected {
		return errors.New("CERTIFICATE_CHALLENGE_UNREACHABLE")
	}
	return nil
}

func probeBinding(ctx context.Context, g Gateway, b Binding) error {
	pair, err := tls.X509KeyPair(b.CertificatePEM, b.KeyPEM)
	if err != nil || len(pair.Certificate) == 0 {
		return errors.New("CERTIFICATE_MATERIAL_INVALID")
	}
	expected := sha256.Sum256(pair.Certificate[0])
	for _, host := range b.Domains {
		dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 10 * time.Second}, Config: &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host, InsecureSkipVerify: true, VerifyConnection: func(state tls.ConnectionState) error {
			// 材料由已认证 CA 响应交付；显式核验 SNI、有效期和准确指纹也支持 staging CA。
			if len(state.PeerCertificates) == 0 {
				return errors.New("CERTIFICATE_CHAIN_EMPTY")
			}
			leaf := state.PeerCertificates[0]
			if leaf.VerifyHostname(host) != nil || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) || sha256.Sum256(leaf.Raw) != expected {
				return errors.New("CERTIFICATE_FINGERPRINT_MISMATCH")
			}
			return nil
		}}}
		conn, err := dialer.DialContext(ctx, "tcp", g.HTTPSAddress)
		if err != nil {
			return errors.New("CERTIFICATE_TLS_NOT_READY")
		}
		peer := conn.(*tls.Conn).ConnectionState().PeerCertificates
		_ = conn.Close()
		if len(peer) == 0 {
			return errors.New("CERTIFICATE_CHAIN_EMPTY")
		}
		actual := sha256.Sum256(peer[0].Raw)
		if hex.EncodeToString(actual[:]) != hex.EncodeToString(expected[:]) {
			return errors.New("CERTIFICATE_FINGERPRINT_MISMATCH")
		}
	}
	return nil
}
