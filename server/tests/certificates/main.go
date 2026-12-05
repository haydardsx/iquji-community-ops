package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
)

const testDomain = "app.example.test"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run() error {
	for _, id := range []string{"one", "two"} {
		for _, dir := range []string{"dynamic", "certificates", "plugin", "gateway"} {
			if err := os.MkdirAll(filepath.Join("/data", id, dir), 0700); err != nil {
				return err
			}
		}
	}
	if os.Getenv("PREPARE_ONLY") != "" {
		return nil
	}
	authority, err := newAuthority()
	if err != nil {
		return err
	}
	server := &http.Server{Addr: ":9443", Handler: authority, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go func() { _ = server.ListenAndServeTLS("/data/authority.crt", "/data/authority.key") }()
	cert, key, err := authority.material(testDomain)
	if err != nil {
		return err
	}
	expected, err := fingerprintPEM(cert, key)
	if err != nil {
		return err
	}
	legacy := map[string]any{"legacy": map[string]any{"Certificates": []any{map[string]any{"domain": map[string]any{"main": testDomain}, "certificate": base64.StdEncoding.EncodeToString(cert), "key": base64.StdEncoding.EncodeToString(key)}}}}
	if err = privateJSON("/data/acme.json", legacy); err != nil {
		return err
	}
	raw, err := os.ReadFile("/data/acme.json")
	if err != nil {
		return err
	}
	legacyHash := sha256.Sum256(raw)
	for _, id := range []string{"one", "two"} {
		root := "/data/" + id
		if err = os.WriteFile(root+"/certificates/legacy.crt", cert, 0600); err != nil {
			return err
		}
		if err = os.WriteFile(root+"/certificates/legacy.key", key, 0600); err != nil {
			return err
		}
		if err = privateJSON(root+"/dynamic/legacy.yml", map[string]any{"tls": map[string]any{"certificates": []any{map[string]string{"certFile": root + "/certificates/legacy.crt", "keyFile": root + "/certificates/legacy.key"}}}}); err != nil {
			return err
		}
	}
	if err = expectFingerprint(testDomain, expected); err != nil {
		return fmt.Errorf("既有入口: %w", err)
	}
	gateways := []*process{}
	defer func() {
		for _, p := range gateways {
			_ = p.stop()
		}
	}()
	for _, id := range []string{"one", "two"} {
		p, e := startGateway(id)
		if e != nil {
			return e
		}
		gateways = append(gateways, p)
	}
	one, err := startCertificate("one")
	if err != nil {
		return err
	}
	defer func() { _ = one.stop() }()
	two, err := startCertificate("two")
	if err != nil {
		return err
	}
	defer func() { _ = two.stop() }()
	for _, id := range []string{"one", "two"} {
		if err = configure(id, []certplugin.Gateway{localGateway(id)}); err != nil {
			return err
		}
	}
	identity := func(id string) (string, error) {
		var out struct {
			CertificatePEM string `json:"certificatePEM"`
		}
		err := call("/data/"+id+"/cert.sock", "certificate.relay_identity", map[string]any{}, &out)
		return out.CertificatePEM, err
	}
	ownerIdentity, err := identity("one")
	if err != nil {
		return err
	}
	peerIdentity, err := identity("two")
	if err != nil {
		return err
	}
	grant := certplugin.RelayGrant{OwnerID: "owner_one", CertificateID: "certificate", CertificatePEM: ownerIdentity, Domains: []string{testDomain}}
	if err = call("/data/two/cert.sock", "certificate.relay_grant", grant, nil); err != nil {
		return err
	}
	remote := localGateway("two")
	remote.Socket = ""
	remote.RelayAddress = "certificate-runner:9281"
	remote.RelayCertificatePEM = peerIdentity
	if err = call("/data/one/cert.sock", "certificate.add_gateway", remote, nil); err != nil {
		return err
	}
	request := certplugin.Request{ID: "certificate", OwnerID: "owner_one", Domains: []string{testDomain}, GatewayIDs: []string{"one", "two"}, ChallengeType: "http-01"}
	// 从 Traefik acme.json 形态材料导入，而不是重新生成旧证书。
	adopted, err := readLegacy(raw, request)
	if err != nil {
		return err
	}
	var adoption certplugin.Status
	if err = call("/data/one/cert.sock", "certificate.adopt", adopted, &adoption); err != nil {
		return fmt.Errorf("接管: %w", err)
	}
	if adoption.Fingerprint != expected {
		return errors.New("接管改变旧指纹")
	}
	if err = expectFingerprint(testDomain, expected); err != nil {
		return err
	}
	after, err := os.ReadFile("/data/acme.json")
	if err != nil || sha256.Sum256(after) != legacyHash {
		return errors.New("接管改变旧acme.json")
	}
	for _, id := range []string{"one", "two"} {
		if err = os.Rename("/data/"+id+"/dynamic/legacy.yml", "/data/"+id+"/legacy.adopted"); err != nil {
			return err
		}
	}
	if err = expectFingerprint(testDomain, expected); err != nil {
		return err
	}
	issued, _, _ := authority.counts()
	if issued != 0 {
		return errors.New("接管意外调用签发")
	}
	competitor := request
	competitor.ID = "competitor"
	competitor.OwnerID = "owner_two"
	competitor.GatewayIDs = []string{"two"}
	if err = call("/data/two/cert.sock", "certificate.request", competitor, nil); err == nil || err.Error() != "CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER" {
		return fmt.Errorf("负责人保护失效: %v", err)
	}
	if err = two.stop(); err != nil {
		return err
	}
	two, err = startCertificate("two")
	if err != nil {
		return err
	}
	restored, err := identity("two")
	if err != nil || restored != peerIdentity {
		return errors.New("relay重启身份改变")
	}
	if err = one.stop(); err != nil {
		return err
	}
	if err = advanceRenewal("one", false); err != nil {
		return err
	}
	one, err = startCertificate("one")
	if err != nil {
		return err
	}
	var renewed certplugin.Status
	if err = waitFor(func() error {
		s, e := status("one")
		if e != nil {
			return e
		}
		if s.State != "valid" || s.Fingerprint == expected || s.ErrorCode != "" {
			return fmt.Errorf("等待双入口续期: %s", s.ErrorCode)
		}
		renewed = s
		return nil
	}); err != nil {
		_, _, reason := authority.counts()
		return fmt.Errorf("%w; CA=%s", err, reason)
	}
	if err = expectFingerprint(testDomain, renewed.Fingerprint); err != nil {
		return err
	}
	if err = one.stop(); err != nil {
		return err
	}
	if err = advanceRenewal("one", true); err != nil {
		return err
	}
	one, err = startCertificate("one")
	if err != nil {
		return err
	}
	if err = waitFor(func() error {
		s, e := status("one")
		if e != nil {
			return e
		}
		if s.ErrorCode != "CERTIFICATE_DISTRIBUTION_FAILED" {
			return fmt.Errorf("等待回退: %s", s.ErrorCode)
		}
		if s.State != "valid" || s.Fingerprint != renewed.Fingerprint {
			return errors.New("回退丢失有效旧证书")
		}
		return nil
	}); err != nil {
		return err
	}
	if err = expectFingerprint(testDomain, renewed.Fingerprint); err != nil {
		return err
	}
	issued, checks, reason := authority.counts()
	if issued != 2 || checks != 4 || reason != "" {
		return fmt.Errorf("ACME验收次数错误: issued=%d probes=%d error=%s", issued, checks, reason)
	}
	if err = call("/data/one/cert.sock", "plugin.stop", map[string]any{}, nil); err != nil {
		return err
	}
	if err = call("/data/two/cert.sock", "certificate.relay_revoke", map[string]string{"ownerId": "wrong", "id": "certificate"}, nil); err == nil {
		return errors.New("错误负责人撤销授权")
	}
	if err = call("/data/two/cert.sock", "certificate.relay_revoke", map[string]string{"ownerId": "owner_one", "id": "certificate"}, nil); err != nil {
		return err
	}
	report := map[string]any{"result": "passed", "authority": "isolated ACME protocol fixture", "gateways": 2, "adoptionPreservedFingerprint": true, "acmeFileUnchanged": true, "relayRestartPreservedIdentity": true, "competingOwnerRejected": true, "issuedCertificates": issued, "challengeChecks": checks, "multiGatewayRenewal": true, "distributionRollback": true, "invalidRevokeRejected": true}
	return json.NewEncoder(os.Stdout).Encode(report)
}
func readLegacy(data []byte, request certplugin.Request) (certplugin.Adoption, error) {
	var resolvers map[string]struct {
		Certificates []struct {
			Certificate string `json:"certificate"`
			Key         string `json:"key"`
			Domain      struct {
				Main string `json:"main"`
			} `json:"domain"`
		} `json:"Certificates"`
	}
	if err := json.Unmarshal(data, &resolvers); err != nil {
		return certplugin.Adoption{}, err
	}
	for _, resolver := range resolvers {
		for _, item := range resolver.Certificates {
			if item.Domain.Main != testDomain {
				continue
			}
			cert, err := base64.StdEncoding.DecodeString(item.Certificate)
			if err != nil {
				return certplugin.Adoption{}, err
			}
			key, err := base64.StdEncoding.DecodeString(item.Key)
			if err != nil {
				return certplugin.Adoption{}, err
			}
			return certplugin.Adoption{Request: request, CertificatePEM: string(cert), KeyPEM: string(key)}, nil
		}
	}
	return certplugin.Adoption{}, errors.New("旧证书材料缺失")
}
