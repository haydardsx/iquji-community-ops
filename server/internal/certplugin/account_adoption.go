package certplugin

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/acme"
)

// AccountAdoption 只通过宿主认证的 Unix socket 交付；私钥不得进入资产、状态或日志。
type AccountAdoption struct {
	HandoverID   string `json:"handoverId"`
	DirectoryURL string `json:"directoryUrl"`
	Email        string `json:"email"`
	URI          string `json:"uri"`
	PrivateKey   []byte `json:"privateKey"`
}

func parseAdoptedAccount(input AccountAdoption) (crypto.Signer, []byte, error) {
	directory, err := url.Parse(input.DirectoryURL)
	if err != nil {
		return nil, nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_INVALID")
	}
	account, err := url.Parse(input.URI)
	if err != nil || directory.Scheme != "https" || directory.Host == "" || account.Scheme != "https" || account.Host != directory.Host || account.User != nil || account.Fragment != "" || account.RawQuery != "" || !strings.HasPrefix(account.Path, "/acme/acct/") {
		return nil, nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_INVALID")
	}
	if input.DirectoryURL != LetsEncryptDirectory && input.DirectoryURL != LetsEncryptStagingDirectory {
		return nil, nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_UNSUPPORTED")
	}
	data := input.PrivateKey
	if block, _ := pem.Decode(data); block != nil {
		data = block.Bytes
	}
	var key any
	key, err = x509.ParsePKCS8PrivateKey(data)
	if err != nil {
		key, err = x509.ParseECPrivateKey(data)
	}
	if err != nil {
		key, err = x509.ParsePKCS1PrivateKey(data)
	}
	if err != nil {
		return nil, nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	signer, ok := key.(crypto.Signer)
	if !ok {
		return nil, nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	switch key.(type) {
	case *ecdsa.PrivateKey, *rsa.PrivateKey:
	default:
		return nil, nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	der, err := x509.MarshalPKCS8PrivateKey(signer)
	if err != nil {
		return nil, nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	return signer, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), nil
}

func adoptedAccount(root string, config Config) (*AccountAdoption, crypto.Signer, error) {
	raw, err := os.ReadFile(filepath.Join(accountRoot(root, config.DirectoryURL), "adopted-account.json"))
	if os.IsNotExist(err) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	var input AccountAdoption
	if json.Unmarshal(raw, &input) != nil || input.DirectoryURL != config.DirectoryURL {
		return nil, nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_INVALID")
	}
	signer, _, err := parseAdoptedAccount(input)
	return &input, signer, err
}

func (m *Manager) AdoptAccount(input AccountAdoption) (map[string]any, error) {
	return m.prepareAccountAdoption(input, true)
}

func (m *Manager) prepareAccountAdoption(input AccountAdoption, persist bool) (map[string]any, error) {
	signer, key, err := parseAdoptedAccount(input)
	if err != nil {
		return nil, err
	}
	if !validID.MatchString(input.HandoverID) {
		return nil, errors.New("CERTIFICATE_HANDOVER_INVALID")
	}
	m.operation.Lock()
	defer m.operation.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return nil, errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if input.DirectoryURL != m.config.DirectoryURL || input.Email != m.config.Email {
		return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH")
	}
	if len(m.records) != 0 {
		return nil, errors.New("CERTIFICATE_HANDOVER_EXISTING_REGISTRATION")
	}
	public, err := x509.MarshalPKIXPublicKey(signer.Public())
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(public)
	previous, oldSigner, err := adoptedAccount(m.root, m.config)
	if err != nil {
		return nil, err
	}
	if previous != nil {
		oldPublic, _ := x509.MarshalPKIXPublicKey(oldSigner.Public())
		if previous.URI != input.URI || sha256.Sum256(oldPublic) != sum {
			return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_CONFLICT")
		}
	} else if m.client.KID != "" {
		return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_CONFLICT")
	}
	if !persist {
		return map[string]any{"ready": true, "fingerprint": hex.EncodeToString(sum[:])}, nil
	}
	input.PrivateKey = key
	// 单个受限文件原子持久化账户密钥及 URI，重启不会组合出不匹配身份。
	if err = writePrivateJSON(filepath.Join(accountRoot(m.root, input.DirectoryURL), "adopted-account.json"), input); err != nil {
		return nil, err
	}
	m.client = &acme.Client{Key: signer, KID: acme.KeyID(input.URI), DirectoryURL: input.DirectoryURL, HTTPClient: m.client.HTTPClient, UserAgent: m.client.UserAgent}
	return map[string]any{"adopted": true, "fingerprint": hex.EncodeToString(sum[:])}, nil
}
