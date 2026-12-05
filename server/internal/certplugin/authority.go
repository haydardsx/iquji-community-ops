package certplugin

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/crypto/acme"
)

const LetsEncryptDirectory = "https://acme-v02.api.letsencrypt.org/directory"
const LetsEncryptStagingDirectory = "https://acme-staging-v02.api.letsencrypt.org/directory"
const ZeroSSLDirectory = "https://acme.zerossl.com/v2/DV90"

// EABCredentials 仅经受控宿主与 Unix 管理接口传递，不写入普通配置或状态响应。
type EABCredentials struct {
	KID     string `json:"kid"`
	HMACKey string `json:"hmacKey"`
}

func (e EABCredentials) Validate() error {
	if e.KID == "" || len(e.KID) > 4096 || strings.ContainsAny(e.KID, "\r\n\x00") {
		return errors.New("CERTIFICATE_EAB_INVALID")
	}
	if e.HMACKey == "" || len(e.HMACKey) > 4096 || strings.ContainsAny(e.HMACKey, "+/\r\n \t") {
		return errors.New("CERTIFICATE_EAB_INVALID")
	}
	raw := strings.TrimRight(e.HMACKey, "=")
	decoded, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || len(decoded) == 0 || len(e.HMACKey)-len(raw) > 2 || base64.RawURLEncoding.EncodeToString(decoded) != raw {
		return errors.New("CERTIFICATE_EAB_INVALID")
	}
	return nil
}

func (c Config) Normalize() (Config, error) {
	if c.Provider == "" {
		if c.DirectoryURL == "" || c.DirectoryURL == LetsEncryptDirectory {
			c.Provider = "letsencrypt"
		} else if c.DirectoryURL == LetsEncryptStagingDirectory {
			c.Provider = "letsencrypt-staging"
		} else if c.DirectoryURL == ZeroSSLDirectory {
			c.Provider = "zerossl"
		} else {
			c.Provider = "custom"
		}
	}
	expected := ""
	switch c.Provider {
	case "letsencrypt":
		expected = LetsEncryptDirectory
	case "letsencrypt-staging":
		expected = LetsEncryptStagingDirectory
	case "zerossl":
		expected = ZeroSSLDirectory
	case "buypass":
		return c, errors.New("CERTIFICATE_CA_DISCONTINUED")
	case "custom":
	default:
		return c, errors.New("CERTIFICATE_CA_INVALID")
	}
	if expected != "" {
		if c.DirectoryURL != "" && c.DirectoryURL != expected {
			return c, errors.New("CERTIFICATE_CA_DIRECTORY_MISMATCH")
		}
		c.DirectoryURL = expected
	}
	u, err := url.Parse(c.DirectoryURL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return c, errors.New("CERTIFICATE_PLUGIN_CONFIG_INVALID")
	}
	if c.Provider == "zerossl" && !c.EABEnabled {
		return c, errors.New("CERTIFICATE_EAB_REQUIRED")
	}
	if c.EAB != nil {
		copy := *c.EAB
		c.EAB = &copy
		if !c.EABEnabled {
			return c, errors.New("CERTIFICATE_EAB_INVALID")
		}
		if err := c.EAB.Validate(); err != nil {
			return c, err
		}
	}
	return c, nil
}

func accountRoot(root, directory string) string {
	sum := sha256.Sum256([]byte(directory))
	return filepath.Join(root, "accounts", hex.EncodeToString(sum[:]))
}

func loadAuthority(root string, config Config) (Config, *acme.Client, error) {
	dir := accountRoot(root, config.DirectoryURL)
	// 旧单账户只迁移到旧配置所属目录，禁止跨 CA 复用账户密钥。
	if _, err := os.Stat(filepath.Join(dir, "account.pem")); os.IsNotExist(err) {
		var old Config
		data, readErr := os.ReadFile(filepath.Join(root, "config.json"))
		if readErr == nil && json.Unmarshal(data, &old) == nil && old.DirectoryURL == config.DirectoryURL {
			if key, err := os.ReadFile(filepath.Join(root, "account.pem")); err == nil {
				if _, err = parseKey(key); err != nil {
					return config, nil, err
				}
				if err = atomicPrivate(filepath.Join(dir, "account.pem"), key); err != nil {
					return config, nil, err
				}
			}
		}
	}
	key, err := loadAccount(dir)
	if err != nil {
		return config, nil, err
	}
	if config.EABEnabled {
		credentialPath := filepath.Join(dir, "eab.json")
		if config.EAB == nil {
			data, readErr := os.ReadFile(credentialPath)
			var credentials EABCredentials
			if readErr != nil || strictDecode(data, &credentials) != nil {
				return config, nil, errors.New("CERTIFICATE_EAB_REQUIRED")
			}
			config.EAB = &credentials
		}
		if err := config.EAB.Validate(); err != nil {
			return config, nil, err
		}
		if err := writePrivateJSON(credentialPath, config.EAB); err != nil {
			return config, nil, err
		}
	}
	client := &acme.Client{Key: key, DirectoryURL: config.DirectoryURL, HTTPClient: &http.Client{Timeout: 45 * time.Second}, UserAgent: "IQuOps-cert-plugin/1"}
	adopted, signer, err := adoptedAccount(root, config)
	if err != nil {
		return config, nil, err
	}
	if adopted != nil {
		client.Key, client.KID = signer, acme.KeyID(adopted.URI)
	}
	return config, client, nil
}

func (m *Manager) registerAccount(ctx context.Context) error {
	// 接管账户沿用原 URI/KID，不重新注册，也不改写原账户联系人。
	if m.client.KID != "" {
		return nil
	}
	directory, err := m.client.Discover(ctx)
	if err != nil {
		return err
	}
	if directory.ExternalAccountRequired && !m.config.EABEnabled {
		return errors.New("CERTIFICATE_EAB_REQUIRED")
	}
	account := &acme.Account{}
	if m.config.Email != "" {
		account.Contact = []string{"mailto:" + m.config.Email}
	}
	if m.config.EABEnabled {
		if m.config.EAB == nil {
			return errors.New("CERTIFICATE_EAB_REQUIRED")
		}
		key, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(m.config.EAB.HMACKey, "="))
		if err != nil {
			return errors.New("CERTIFICATE_EAB_INVALID")
		}
		account.ExternalAccountBinding = &acme.ExternalAccountBinding{KID: m.config.EAB.KID, Key: key}
	}
	_, err = m.client.Register(ctx, account, func(string) bool { return true })
	if errors.Is(err, acme.ErrAccountAlreadyExists) {
		return nil
	}
	return err
}
