package certplugin

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// RelayGrant 由已确认的宿主通过 Unix 管理接口交付，只授权指定证书的域名。
type RelayGrant struct {
	OwnerID        string   `json:"ownerId"`
	CertificateID  string   `json:"certificateId"`
	CertificatePEM string   `json:"certificatePEM"`
	Domains        []string `json:"domains"`
}

type relayChallenge struct {
	Value   string
	Expires time.Time
}

type Relay struct {
	operation  sync.Mutex
	mu         sync.RWMutex
	root       string
	identity   relayIdentity
	pair       tls.Certificate
	grants     map[string]RelayGrant
	challenges map[string]relayChallenge
	local      func() (Gateway, error)
	statuses   func() []Status
}

func NewRelay(root string, local func() (Gateway, error)) (*Relay, error) {
	identity, pair, err := loadRelayIdentity(root)
	if err != nil {
		return nil, err
	}
	r := &Relay{root: root, identity: identity, pair: pair, grants: map[string]RelayGrant{}, challenges: map[string]relayChallenge{}, local: local}
	data, err := os.ReadFile(filepath.Join(root, "relay-grants.json"))
	if err == nil {
		err = strictDecode(data, &r.grants)
	}
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	return r, nil
}

func (r *Relay) Grant(g RelayGrant) error {
	r.operation.Lock()
	defer r.operation.Unlock()
	if r.statuses != nil {
		for _, status := range r.statuses() {
			for _, host := range g.Domains {
				if status.State != "released" && slices.Contains(status.Domains, host) && status.OwnerID != g.OwnerID {
					return errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
				}
			}
		}
	}
	if !validID.MatchString(g.OwnerID) || !validID.MatchString(g.CertificateID) || len(g.Domains) == 0 {
		return errors.New("CERTIFICATE_RELAY_GRANT_INVALID")
	}
	if _, err := relayCertificate(g.CertificatePEM); err != nil {
		return err
	}
	for _, host := range g.Domains {
		if err := (Config{OwnerID: g.OwnerID, Gateways: []Gateway{{ID: "local"}}}).validateRequest(Request{ID: g.CertificateID, OwnerID: g.OwnerID, Domains: []string{host}, GatewayIDs: []string{"local"}, ChallengeType: "http-01"}); err != nil {
			return err
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, previous := range r.grants {
		for _, host := range g.Domains {
			if slices.Contains(previous.Domains, host) && (id != g.CertificateID || previous.OwnerID != g.OwnerID || previous.CertificatePEM != g.CertificatePEM) {
				return errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
			}
		}
	}
	previous, existed := r.grants[g.CertificateID]
	if existed && (previous.OwnerID != g.OwnerID || previous.CertificatePEM != g.CertificatePEM || !slices.Equal(previous.Domains, g.Domains)) {
		return errors.New("CERTIFICATE_RELAY_GRANT_CONFLICT")
	}
	g.Domains = slices.Clone(g.Domains)
	r.grants[g.CertificateID] = g
	if err := writePrivateJSON(filepath.Join(r.root, "relay-grants.json"), r.grants); err != nil {
		if existed {
			r.grants[g.CertificateID] = previous
		} else {
			delete(r.grants, g.CertificateID)
		}
		return err
	}
	return nil
}

func (r *Relay) Revoke(owner, id string) error {
	r.operation.Lock()
	defer r.operation.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	previous, ok := r.grants[id]
	if !ok {
		return nil
	}
	if previous.OwnerID != owner {
		return errors.New("CERTIFICATE_OWNER_MISMATCH")
	}
	delete(r.grants, id)
	if err := writePrivateJSON(filepath.Join(r.root, "relay-grants.json"), r.grants); err != nil {
		r.grants[id] = previous
		return err
	}
	for _, host := range previous.Domains {
		for token := range r.challenges {
			if len(token) > len(host) && token[:len(host)+1] == host+"/" {
				delete(r.challenges, token)
			}
		}
	}
	return nil
}

func (r *Relay) Challenge(host, token string) (string, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	value, ok := r.challenges[host+"/"+token]
	return value.Value, ok && value.Expires.After(time.Now())
}

func (r *Relay) TLSConfig() *tls.Config {
	return &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{r.pair}, ClientAuth: tls.RequireAnyClientCert, VerifyConnection: func(state tls.ConnectionState) error {
		if len(state.PeerCertificates) != 1 {
			return errors.New("CERTIFICATE_RELAY_UNAUTHORIZED")
		}
		peer := state.PeerCertificates[0]
		if peer.NotBefore.After(time.Now()) || !peer.NotAfter.After(time.Now()) {
			return errors.New("CERTIFICATE_RELAY_UNAUTHORIZED")
		}
		r.mu.RLock()
		defer r.mu.RUnlock()
		for _, g := range r.grants {
			cert, err := relayCertificate(g.CertificatePEM)
			if err == nil && bytes.Equal(cert.Raw, peer.Raw) {
				return nil
			}
		}
		return errors.New("CERTIFICATE_RELAY_UNAUTHORIZED")
	}}
}

type relayCall struct {
	CertificateID string `json:"certificateId"`
	Domain        string `json:"domain"`
	Token         string `json:"token,omitempty"`
	Value         string `json:"value,omitempty"`
	CertPEM       string `json:"certPEM,omitempty"`
	KeyPEM        string `json:"keyPEM,omitempty"`
	Fingerprint   string `json:"fingerprint,omitempty"`
}

func (r *Relay) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var input relayCall
		data, err := io.ReadAll(http.MaxBytesReader(w, request.Body, 1<<20))
		if err != nil || strictDecode(data, &input) != nil || request.Method != http.MethodPost || request.TLS == nil || len(request.TLS.PeerCertificates) != 1 {
			http.Error(w, "invalid", http.StatusBadRequest)
			return
		}
		r.operation.Lock()
		defer r.operation.Unlock()
		r.mu.RLock()
		grant := r.grants[input.CertificateID]
		cert, certErr := relayCertificate(grant.CertificatePEM)
		r.mu.RUnlock()
		if certErr != nil || !bytes.Equal(cert.Raw, request.TLS.PeerCertificates[0].Raw) || !slices.Contains(grant.Domains, input.Domain) {
			http.Error(w, "unauthorized", http.StatusForbidden)
			return
		}
		if err = r.apply(request.Context(), request.URL.Path, input); err != nil {
			http.Error(w, "relay failed", http.StatusBadGateway)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

func (r *Relay) authorizeRequest(request Request) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, grant := range r.grants {
		for _, host := range request.Domains {
			if slices.Contains(grant.Domains, host) && (grant.OwnerID != request.OwnerID || grant.CertificateID != request.ID) {
				return errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
			}
		}
	}
	return nil
}

func (r *Relay) apply(ctx context.Context, action string, input relayCall) error {
	switch action {
	case "/challenge", "/clear-challenge":
		if input.Token == "" || len(input.Token) > 256 || len(input.Value) > 1024 {
			return errors.New("CERTIFICATE_RELAY_CHALLENGE_INVALID")
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		key := input.Domain + "/" + input.Token
		if action == "/clear-challenge" {
			delete(r.challenges, key)
		} else {
			r.challenges[key] = relayChallenge{Value: input.Value, Expires: time.Now().Add(15 * time.Minute)}
		}
		return nil
	case "/bind", "/remove":
		local, err := r.local()
		if err != nil {
			return err
		}
		if action == "/remove" {
			return gatewayCall(ctx, local.Socket, "gateway.remove_certificate", map[string]string{"domain": input.Domain, "fingerprint": input.Fingerprint})
		}
		binding := Binding{Domains: []string{input.Domain}, CertificatePEM: []byte(input.CertPEM), KeyPEM: []byte(input.KeyPEM)}
		if _, err = validateMaterial(material{CertificatePEM: binding.CertificatePEM, KeyPEM: binding.KeyPEM}, binding.Domains, time.Now()); err != nil {
			return err
		}
		return (GatewayBinder{}).Bind(ctx, local, binding)
	default:
		return errors.New("CERTIFICATE_RELAY_ACTION_INVALID")
	}
}

func (r *Relay) Call(ctx context.Context, target Gateway, action string, input relayCall) error {
	cert, err := relayCertificate(target.RelayCertificatePEM)
	if err != nil {
		return err
	}
	transport := &http.Transport{Proxy: nil, DialContext: (&net.Dialer{Timeout: 5 * time.Second}).DialContext, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{r.pair}, InsecureSkipVerify: true, VerifyConnection: func(state tls.ConnectionState) error {
		if len(state.PeerCertificates) != 1 || !bytes.Equal(state.PeerCertificates[0].Raw, cert.Raw) {
			return errors.New("CERTIFICATE_RELAY_IDENTITY_MISMATCH")
		}
		return nil
	}}}
	defer transport.CloseIdleConnections()
	data, _ := json.Marshal(input)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+target.RelayAddress+action, bytes.NewReader(data))
	if err != nil {
		return err
	}
	response, err := (&http.Client{Transport: transport, Timeout: 45 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(request)
	if err != nil {
		return errors.New("CERTIFICATE_RELAY_UNAVAILABLE")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return errors.New("CERTIFICATE_RELAY_REJECTED")
	}
	return nil
}
