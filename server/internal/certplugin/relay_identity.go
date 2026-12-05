package certplugin

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"time"
)

type relayIdentity struct {
	CertificatePEM string `json:"certificatePEM"`
	KeyPEM         string `json:"keyPEM"`
}

func loadRelayIdentity(root string) (relayIdentity, tls.Certificate, error) {
	file := filepath.Join(root, "relay-identity.json")
	var identity relayIdentity
	data, err := os.ReadFile(file)
	if err == nil {
		err = strictDecode(data, &identity)
	} else if os.IsNotExist(err) {
		identity, err = newRelayIdentity()
		if err == nil {
			err = writePrivateJSON(file, identity)
		}
	}
	if err != nil {
		return identity, tls.Certificate{}, err
	}
	pair, err := tls.X509KeyPair([]byte(identity.CertificatePEM), []byte(identity.KeyPEM))
	return identity, pair, err
}

func newRelayIdentity() (relayIdentity, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return relayIdentity{}, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return relayIdentity{}, err
	}
	template := &x509.Certificate{SerialNumber: serial, Subject: pkix.Name{CommonName: "IQuOps certificate relay"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().AddDate(10, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth, x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return relayIdentity{}, err
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return relayIdentity{}, err
	}
	return relayIdentity{CertificatePEM: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})), KeyPEM: string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}))}, nil
}

func relayCertificate(value string) (*x509.Certificate, error) {
	block, remainder := pem.Decode([]byte(value))
	if block == nil || block.Type != "CERTIFICATE" || len(remainder) != 0 {
		return nil, errors.New("CERTIFICATE_RELAY_IDENTITY_INVALID")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil || cert.NotBefore.After(time.Now()) || !cert.NotAfter.After(time.Now()) {
		return nil, errors.New("CERTIFICATE_RELAY_IDENTITY_INVALID")
	}
	return cert, nil
}

func validateRelayTarget(g Gateway) error {
	if _, _, err := net.SplitHostPort(g.RelayAddress); err != nil {
		return errors.New("CERTIFICATE_RELAY_TARGET_INVALID")
	}
	_, err := relayCertificate(g.RelayCertificatePEM)
	return err
}
