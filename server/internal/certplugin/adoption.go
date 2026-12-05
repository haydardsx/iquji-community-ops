package certplugin

import (
	"context"
	"errors"
	"slices"
	"time"
)

// Adoption 仅供受管宿主迁移现有材料；不登记为插件页面动作。
type Adoption struct {
	HandoverID       string              `json:"handoverId,omitempty"`
	Request          Request             `json:"request"`
	PreviousGateways map[string]Material `json:"previousGateways,omitempty"`
	CertificatePEM   string              `json:"certificatePEM"`
	KeyPEM           string              `json:"keyPEM"`
}

func (m *Manager) Adopt(ctx context.Context, input Adoption) (Status, error) {
	if input.HandoverID != "" && !validID.MatchString(input.HandoverID) {
		return Status{}, errors.New("CERTIFICATE_HANDOVER_INVALID")
	}
	candidate := material{CertificatePEM: []byte(input.CertificatePEM), KeyPEM: []byte(input.KeyPEM)}
	if _, err := validateMaterial(candidate, input.Request.Domains, m.now()); err != nil {
		return Status{}, err
	}
	for id, previous := range input.PreviousGateways {
		if !slices.Contains(input.Request.GatewayIDs, id) {
			return Status{}, errors.New("CERTIFICATE_GATEWAY_INVALID")
		}
		if len(previous.CertificatePEM) != 0 {
			if _, err := validateMaterial(previous, input.Request.Domains, m.now()); err != nil {
				return Status{}, err
			}
		}
	}
	m.operation.Lock()
	defer m.operation.Unlock()
	unlockRelay := func() {}
	if m.relay != nil {
		m.relay.operation.Lock()
		unlockRelay = m.relay.operation.Unlock
		defer func() { unlockRelay() }()
		if err := m.relay.authorizeRequest(input.Request); err != nil {
			return Status{}, err
		}
	}
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if err := m.config.validateRequest(input.Request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	if err := m.validateRequestOwnership(input.Request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	input.Request.Domains = slices.Clone(input.Request.Domains)
	input.Request.GatewayIDs = slices.Clone(input.Request.GatewayIDs)
	current := m.records[input.Request.ID]
	if current != nil {
		if current.HandoverID != input.HandoverID {
			m.mu.Unlock()
			return Status{}, errors.New("CERTIFICATE_ADOPTION_CONFLICT")
		}
		if current.Status.State == "released" {
			m.mu.Unlock()
			return Status{}, errors.New("CERTIFICATE_OWNER_RELEASED")
		}
		if string(current.Current.CertificatePEM) != input.CertificatePEM || !slices.Equal(current.Request.Domains, input.Request.Domains) || !slices.Equal(current.Request.GatewayIDs, input.Request.GatewayIDs) {
			m.mu.Unlock()
			return Status{}, errors.New("CERTIFICATE_ADOPTION_CONFLICT")
		}
	} else {
		current = &record{Request: input.Request, Current: candidate, Status: Status{ID: input.Request.ID, OwnerID: input.Request.OwnerID, Domains: slices.Clone(input.Request.Domains), GatewayIDs: slices.Clone(input.Request.GatewayIDs), State: "pending"}}
		m.records[input.Request.ID] = current
		current.HandoverID, current.HandoverStaged = input.HandoverID, input.HandoverID != ""
	}
	if !current.Binding {
		current.PreviousGateways = map[string]material{}
		for id, previous := range input.PreviousGateways {
			current.PreviousGateways[id] = material{CertificatePEM: slices.Clone(previous.CertificatePEM), KeyPEM: slices.Clone(previous.KeyPEM)}
		}
	}
	m.mu.Unlock()
	unlockRelay()
	unlockRelay = func() {}
	// 接管必须从实际 SNI 入口确认材料；保留原材料用于分发失败后的恢复。
	if err := m.commitBindings(ctx, current, candidate); err != nil {
		return Status{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	current.Status.NextAttempt = m.now().Add(24 * time.Hour)
	if err := m.saveLocked(); err != nil {
		return Status{}, err
	}
	return cloneStatus(current.Status), nil
}
