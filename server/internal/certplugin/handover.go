package certplugin

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

// 接管控制只暴露于受限 Unix socket；不接受网络上的任意材料或实例身份。
type HandoverControl struct {
	ID             string   `json:"id"`
	CertificateIDs []string `json:"certificateIds"`
}

type HandoverPreflight struct {
	BeforeSwitch bool      `json:"beforeSwitch,omitempty"`
	Requests     []Request `json:"requests"`
	DirectoryURL string    `json:"directoryUrl"`
	Email        string    `json:"email"`
}

func (d *Daemon) invokeHandover(ctx context.Context, method string, params json.RawMessage) (any, error) {
	d.mu.RLock()
	m := d.manager
	d.mu.RUnlock()
	if m == nil {
		return nil, errors.New("CERTIFICATE_PLUGIN_NOT_CONFIGURED")
	}
	if method == "certificate.handover_account" || method == "certificate.handover_account_check" {
		var input AccountAdoption
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		return m.prepareAccountAdoption(input, method == "certificate.handover_account")
	}
	if method == "certificate.handover_preflight" {
		var input HandoverPreflight
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		return map[string]any{"ready": true}, m.PreflightHandover(ctx, input)
	}
	var input HandoverControl
	if strictDecode(params, &input) != nil {
		return nil, errors.New("PLUGIN_INPUT_INVALID")
	}
	if method != "certificate.handover_commit" && method != "certificate.handover_abort" {
		return nil, errors.New("CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED")
	}
	return map[string]any{"completed": true}, m.ControlHandover(input, method == "certificate.handover_commit")
}

// PreflightHandover 只验证账户和真实 challenge 转发，不联系 CA 或触发订单。
func (m *Manager) PreflightHandover(ctx context.Context, input HandoverPreflight) error {
	m.operation.Lock()
	defer m.operation.Unlock()
	m.mu.RLock()
	config := m.config
	for _, record := range m.records {
		if record.Status.State != "released" || slices.ContainsFunc(input.Requests, func(request Request) bool { return request.ID == record.Request.ID }) {
			m.mu.RUnlock()
			return errors.New("CERTIFICATE_HANDOVER_EXISTING_REGISTRATION")
		}
	}
	m.mu.RUnlock()
	if config.DirectoryURL != input.DirectoryURL || config.Email != input.Email || len(input.Requests) == 0 {
		return errors.New("CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH")
	}
	for _, request := range input.Requests {
		if err := config.validateRequest(request); err != nil {
			return err
		}
		for _, target := range m.gateways(request) {
			if target.RelayAddress != "" {
				return errors.New("CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED")
			}
		}
		for _, host := range request.Domains {
			var nonce [24]byte
			if _, err := rand.Read(nonce[:]); err != nil {
				return err
			}
			token := "ops-handover-" + hex.EncodeToString(nonce[:])
			m.mu.Lock()
			m.challenges[host+"/"+token] = token
			m.mu.Unlock()
			for _, target := range m.gateways(request) {
				if input.BeforeSwitch {
					target.HTTPAddress = "127.0.0.1:9180"
				}
				err := m.probeHTTP(ctx, target, host, token, token)
				m.mu.Lock()
				delete(m.challenges, host+"/"+token)
				m.mu.Unlock()
				if err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// ControlHandover 原子登记整批续期或先撤销本次登记。回退保留已分发文件，由宿主恢复原入口配置。
func (m *Manager) ControlHandover(input HandoverControl, commit bool) error {
	if !validID.MatchString(input.ID) || len(input.CertificateIDs) == 0 {
		return errors.New("CERTIFICATE_HANDOVER_INVALID")
	}
	m.operation.Lock()
	defer m.operation.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	previous := make(map[string]*record, len(m.records))
	for id, current := range m.records {
		copy := *current
		previous[id] = &copy
	}
	for _, id := range input.CertificateIDs {
		current := m.records[id]
		if current == nil && !commit {
			continue
		}
		if current == nil || current.HandoverID != input.ID || commit && current.Binding {
			return errors.New("CERTIFICATE_HANDOVER_CONFLICT")
		}
		if commit && current.Status.State != "valid" {
			return errors.New("CERTIFICATE_HANDOVER_NOT_READY")
		}
	}
	for id, current := range m.records {
		if current.HandoverID == input.ID && !slices.Contains(input.CertificateIDs, id) {
			return errors.New("CERTIFICATE_HANDOVER_CONFLICT")
		}
	}
	for _, id := range input.CertificateIDs {
		if commit {
			m.records[id].HandoverStaged = false
			m.records[id].Status.NextAttempt = m.now().Add(24 * time.Hour)
		} else {
			delete(m.records, id)
		}
	}
	if err := m.saveLocked(); err != nil {
		m.records = previous
		return err
	}
	return nil
}
