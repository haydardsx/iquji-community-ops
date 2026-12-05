package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// 此服务只模拟 ACME 协议；实际 challenge、relay 和入口 TLS 均经 Docker 网络。
type testAuthority struct {
	mu             sync.Mutex
	key            *ecdsa.PrivateKey
	cert           *x509.Certificate
	orders         map[int]*testOrder
	issued, checks int
	failure        string
}
type testOrder struct {
	id                  int
	host                string
	accepted, finalized bool
	certificate         []byte
}

const authorityURL = "https://certificate-runner:9443"

func newAuthority() (*testAuthority, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "IQuOps isolated acceptance CA"}, DNSNames: []string{"certificate-runner"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(120 * 24 * time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}
	cert, err = x509.ParseCertificate(der)
	if err != nil {
		return nil, err
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	if err = os.WriteFile("/data/authority.crt", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600); err != nil {
		return nil, err
	}
	if err = os.WriteFile("/data/authority.key", pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), 0600); err != nil {
		return nil, err
	}
	return &testAuthority{key: key, cert: cert, orders: map[int]*testOrder{}}, nil
}
func (a *testAuthority) material(host string) ([]byte, []byte, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	cert, err := a.sign([]string{host}, &key.PublicKey)
	if err != nil {
		return nil, nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	return cert, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), err
}
func (a *testAuthority) sign(hosts []string, key any) ([]byte, error) {
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	if err != nil {
		return nil, err
	}
	leaf := &x509.Certificate{SerialNumber: serial, DNSNames: hosts, Subject: pkix.Name{CommonName: hosts[0]}, NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(90 * 24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, leaf, a.cert, key, a.key)
	if err != nil {
		return nil, err
	}
	return append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: a.cert.Raw})...), nil
}
func payload(r *http.Request, v any) error {
	var jws struct {
		Payload string `json:"payload"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&jws); err != nil {
		return err
	}
	data, err := base64.RawURLEncoding.DecodeString(jws.Payload)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, v)
}
func (a *testAuthority) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	w.Header().Set("Replay-Nonce", base64.RawURLEncoding.EncodeToString([]byte(time.Now().String())))
	w.Header().Set("Content-Type", "application/json")
	write := func(v any) { _ = json.NewEncoder(w).Encode(v) }
	fail := func(err error) {
		a.failure = err.Error()
		http.Error(w, `{"type":"urn:ietf:params:acme:error:serverInternal","detail":"isolated acceptance failed"}`, 500)
	}
	if r.URL.Path == "/directory" {
		write(map[string]string{"newNonce": authorityURL + "/nonce", "newAccount": authorityURL + "/account", "newOrder": authorityURL + "/new-order"})
		return
	}
	if r.URL.Path == "/nonce" {
		w.WriteHeader(200)
		return
	}
	if r.URL.Path == "/account" {
		w.Header().Set("Location", authorityURL+"/account/1")
		w.WriteHeader(201)
		write(map[string]string{"status": "valid", "orders": authorityURL + "/orders"})
		return
	}
	if r.URL.Path == "/new-order" {
		var input struct {
			Identifiers []struct {
				Value string `json:"value"`
			} `json:"identifiers"`
		}
		if err := payload(r, &input); err != nil || len(input.Identifiers) != 1 {
			fail(errors.New("ACME订单声明无效"))
			return
		}
		id := len(a.orders) + 1
		o := &testOrder{id: id, host: input.Identifiers[0].Value}
		a.orders[id] = o
		w.Header().Set("Location", fmt.Sprintf("%s/order/%d", authorityURL, id))
		w.WriteHeader(201)
		write(a.order(o))
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/"), "/")
	if len(parts) != 2 {
		fail(errors.New("未知ACME路径"))
		return
	}
	id, err := strconv.Atoi(parts[1])
	if err != nil || a.orders[id] == nil {
		fail(errors.New("未知ACME订单"))
		return
	}
	o := a.orders[id]
	token := fmt.Sprintf("token-%d", id)
	challengeURL := fmt.Sprintf("%s/challenge/%d", authorityURL, id)
	switch parts[0] {
	case "order":
		w.Header().Set("Location", fmt.Sprintf("%s/order/%d", authorityURL, id))
		write(a.order(o))
	case "authorization":
		state := "pending"
		if o.accepted {
			state = "valid"
		}
		write(map[string]any{"status": state, "identifier": map[string]string{"type": "dns", "value": o.host}, "challenges": []map[string]string{{"type": "http-01", "url": challengeURL, "token": token, "status": state}}})
	case "challenge":
		first, e := challengeBody("one", o.host, token)
		if e != nil {
			fail(e)
			return
		}
		second, e := challengeBody("two", o.host, token)
		if e != nil {
			fail(e)
			return
		}
		if first != second || !strings.HasPrefix(first, token+".") {
			fail(errors.New("两入口challenge不一致"))
			return
		}
		a.checks += 2
		o.accepted = true
		write(map[string]string{"type": "http-01", "url": challengeURL, "token": token, "status": "valid"})
	case "finalize":
		if !o.accepted {
			fail(errors.New("challenge未完成"))
			return
		}
		var input struct {
			CSR string `json:"csr"`
		}
		if err = payload(r, &input); err != nil {
			fail(err)
			return
		}
		der, e := base64.RawURLEncoding.DecodeString(input.CSR)
		if e != nil {
			fail(e)
			return
		}
		csr, e := x509.ParseCertificateRequest(der)
		if e != nil {
			fail(e)
			return
		}
		if csr.CheckSignature() != nil || len(csr.DNSNames) != 1 || csr.DNSNames[0] != o.host {
			fail(errors.New("CSR域名不一致"))
			return
		}
		o.certificate, e = a.sign(csr.DNSNames, csr.PublicKey)
		if e != nil {
			fail(e)
			return
		}
		o.finalized = true
		a.issued++
		w.Header().Set("Location", fmt.Sprintf("%s/order/%d", authorityURL, id))
		write(a.order(o))
	case "certificate":
		w.Header().Set("Content-Type", "application/pem-certificate-chain")
		_, _ = w.Write(o.certificate)
	default:
		fail(errors.New("未知ACME动作"))
	}
}
func (a *testAuthority) order(o *testOrder) map[string]any {
	state := "pending"
	if o.accepted {
		state = "ready"
	}
	if o.finalized {
		state = "valid"
	}
	return map[string]any{"status": state, "authorizations": []string{fmt.Sprintf("%s/authorization/%d", authorityURL, o.id)}, "finalize": fmt.Sprintf("%s/finalize/%d", authorityURL, o.id), "certificate": fmt.Sprintf("%s/certificate/%d", authorityURL, o.id)}
}
func (a *testAuthority) counts() (int, int, string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.issued, a.checks, a.failure
}
