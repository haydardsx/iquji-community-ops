package certplugin

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"path/filepath"
)

func atomicPrivate(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".pending-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = f.Chmod(0600); err == nil {
		_, err = f.Write(data)
	}
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

func newKey() (crypto.Signer, []byte, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, nil, err
	}
	return key, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), nil
}

func parseKey(data []byte) (crypto.Signer, error) {
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	signer, ok := key.(crypto.Signer)
	if !ok {
		return nil, errors.New("CERTIFICATE_ACCOUNT_KEY_INVALID")
	}
	return signer, nil
}

func loadAccount(root string) (crypto.Signer, error) {
	path := filepath.Join(root, "account.pem")
	data, err := os.ReadFile(path)
	if err == nil {
		if err = os.Chmod(path, 0600); err != nil {
			return nil, err
		}
		return parseKey(data)
	}
	if !os.IsNotExist(err) {
		return nil, err
	}
	key, data, err := newKey()
	if err != nil {
		return nil, err
	}
	if err = atomicPrivate(path, data); err != nil {
		return nil, err
	}
	return key, nil
}

func (m *Manager) saveLocked() error {
	return writePrivateJSON(filepath.Join(m.root, "certificates.json"), m.records)
}

func writePrivateJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return atomicPrivate(path, data)
}

func loadRecords(root string) (map[string]*record, error) {
	result := map[string]*record{}
	data, err := os.ReadFile(filepath.Join(root, "certificates.json"))
	if os.IsNotExist(err) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(filepath.Join(root, "certificates.json"), 0600); err != nil {
		return nil, err
	}
	if err = json.Unmarshal(data, &result); err != nil {
		return nil, errors.New("CERTIFICATE_STATE_INVALID")
	}
	return result, nil
}
