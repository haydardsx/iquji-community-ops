package certplugin

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
)

// Reconfigure 保留负责人和有效证书；更换 CA 使用独立账户及新订单。
func (m *Manager) Reconfigure(config Config) error {
	var err error
	config, err = config.Normalize()
	if err != nil {
		return err
	}
	config.Gateways = slices.Clone(config.Gateways)
	if err := config.Validate(); err != nil {
		return err
	}
	m.operation.Lock()
	defer m.operation.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if m.config.OwnerID != config.OwnerID {
		return errors.New("CERTIFICATE_CONFIG_OWNER_CHANGE_FORBIDDEN")
	}
	activeRecords := false
	for _, record := range m.records {
		if record.Status.State == "released" {
			continue
		}
		activeRecords = true
		if err := config.validateRequest(record.Request); err != nil {
			return err
		}
	}
	if activeRecords {
		for _, previous := range m.config.Gateways {
			if !slices.Contains(config.Gateways, previous) {
				return errors.New("CERTIFICATE_GATEWAY_MIGRATION_REQUIRED")
			}
		}
	}
	for _, record := range m.records {
		if record.Binding && m.config.DirectoryURL != config.DirectoryURL {
			return errors.New("CERTIFICATE_ROLLBACK_REQUIRED")
		}
	}
	if m.config.DirectoryURL != config.DirectoryURL {
		for _, record := range m.records {
			if record.OrderURL != "" && record.OrderDirectory == "" {
				record.OrderDirectory = m.config.DirectoryURL
			}
		}
		if err := m.saveLocked(); err != nil {
			return err
		}
	}
	config, client, err := loadAuthority(m.root, config)
	if err != nil {
		return err
	}
	data, err := json.Marshal(config)
	if err != nil {
		return err
	}
	if err = atomicPrivate(filepath.Join(m.root, "config.json"), data); err != nil {
		return err
	}
	m.config = config
	m.client = client
	return nil
}
