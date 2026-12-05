package certplugin

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestACMEHTTP01IssuesPersistsAndReusesOrder(t *testing.T) {
	root := t.TempDir()
	binder := &fakeBinder{}
	m, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	base := "https://acme.example.test"
	accepted, finalized, orders, probes := false, false, 0, 0
	var cert []byte
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	m.client.HTTPClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
		w := httptest.NewRecorder()
		w.Header().Set("Replay-Nonce", base64.RawURLEncoding.EncodeToString([]byte(time.Now().String())))
		w.Header().Set("Content-Type", "application/json")
		write := func(value any) { _ = json.NewEncoder(w).Encode(value) }
		order := func() map[string]any {
			status := "pending"
			if accepted {
				status = "ready"
			}
			if finalized {
				status = "valid"
			}
			return map[string]any{"status": status, "authorizations": []string{base + "/authorization"}, "finalize": base + "/finalize", "certificate": base + "/certificate"}
		}
		switch req.URL.Path {
		case "/directory":
			write(map[string]any{"newNonce": base + "/nonce", "newAccount": base + "/account", "newOrder": base + "/new-order"})
		case "/nonce":
			w.WriteHeader(http.StatusOK)
		case "/account":
			w.Header().Set("Location", base+"/account/1")
			w.WriteHeader(http.StatusCreated)
			write(map[string]any{"status": "valid", "orders": base + "/orders"})
		case "/new-order":
			orders++
			w.Header().Set("Location", base+"/order/1")
			w.WriteHeader(http.StatusCreated)
			write(order())
		case "/order/1":
			w.Header().Set("Location", base+"/order/1")
			write(order())
		case "/authorization":
			status := "pending"
			if accepted {
				status = "valid"
			}
			write(map[string]any{"status": status, "identifier": map[string]string{"type": "dns", "value": "app.example.test"}, "challenges": []map[string]string{{"type": "http-01", "url": base + "/challenge", "token": "token-one", "status": status}}})
		case "/challenge":
			if probes != 2 {
				t.Fatalf("CA 验证前应核对两个入口，实际 %d", probes)
			}
			accepted = true
			write(map[string]string{"type": "http-01", "url": base + "/challenge", "token": "token-one", "status": "valid"})
		case "/finalize":
			var jws struct {
				Payload string `json:"payload"`
			}
			_ = json.NewDecoder(req.Body).Decode(&jws)
			payload, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
			var final struct {
				CSR string `json:"csr"`
			}
			_ = json.Unmarshal(payload, &final)
			csrDER, _ := base64.RawURLEncoding.DecodeString(final.CSR)
			csr, parseErr := x509.ParseCertificateRequest(csrDER)
			if parseErr != nil {
				t.Fatal(parseErr)
			}
			leaf := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: csr.DNSNames, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(90 * 24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
			der, signErr := x509.CreateCertificate(rand.Reader, leaf, leaf, csr.PublicKey, caKey)
			if signErr != nil {
				t.Fatal(signErr)
			}
			cert = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
			finalized = true
			w.Header().Set("Location", base+"/order/1")
			write(order())
		case "/certificate":
			w.Header().Set("Content-Type", "application/pem-certificate-chain")
			_, _ = w.Write(cert)
		default:
			t.Fatalf("意外 ACME 路径：%s", req.URL.Path)
		}
		result := w.Result()
		result.Request = req
		return result, nil
	})}
	m.probeHTTP = func(_ context.Context, _ Gateway, host, token, expected string) error {
		probes++
		r := httptest.NewRequest(http.MethodGet, ChallengePrefix+token+"?unchanged=1", nil)
		r.Host = host
		w := httptest.NewRecorder()
		m.ChallengeHandler().ServeHTTP(w, r)
		if w.Code != 200 || w.Body.String() != expected {
			t.Fatalf("挑战未就绪：%s", w.Body)
		}
		return nil
	}
	m.probeTLS = func(context.Context, Gateway, Binding) error { return nil }
	status, err := m.Ensure(context.Background(), testRequest())
	if err != nil {
		t.Fatal(err)
	}
	if status.State != "valid" || status.Fingerprint == "" || len(binder.bound) != 2 || orders != 1 {
		t.Fatalf("签发事实错误：%+v", status)
	}
	if _, err = m.Ensure(context.Background(), testRequest()); err != nil || orders != 1 {
		t.Fatalf("幂等调用重复签发：%v", err)
	}
	if len(m.challenges) != 0 {
		t.Fatal("签发后未清理挑战")
	}
	if err = m.Close(); err != nil {
		t.Fatal(err)
	}
	restored, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	restored.client.HTTPClient = &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		t.Fatal("重启后不应重复签发")
		return nil, io.EOF
	})}
	result, err := restored.Ensure(context.Background(), testRequest())
	if err != nil || result.Fingerprint != status.Fingerprint {
		t.Fatalf("重启未保留有效证书：%v", err)
	}
	serialized, _ := json.Marshal(result)
	if strings.Contains(string(serialized), "PRIVATE KEY") {
		t.Fatal("状态暴露密钥")
	}
}

func TestRequestPersistsWithoutCallerLifetime(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	status, err := m.Request(testRequest())
	if err != nil || status.State != "pending" {
		t.Fatal(err)
	}
	m.Close()
	next, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	if len(next.Statuses()) != 1 || next.Statuses()[0].ID != testRequest().ID {
		t.Fatal("请求未持久化")
	}
}
