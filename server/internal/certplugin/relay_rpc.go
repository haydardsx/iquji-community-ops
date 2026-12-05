package certplugin

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
)

func (d *Daemon) RelayHandler() http.Handler  { return d.relay.Handler() }
func (d *Daemon) RelayTLSConfig() *tls.Config { return d.relay.TLSConfig() }

func (d *Daemon) invokeRelay(ctx context.Context, method string, params json.RawMessage) (any, error) {
	switch method {
	case "certificate.relay_identity":
		return map[string]string{"certificatePEM": d.relay.identity.CertificatePEM}, nil
	case "certificate.relay_grant":
		var grant RelayGrant
		if strictDecode(params, &grant) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		d.mu.RLock()
		manager := d.manager
		d.mu.RUnlock()
		if manager != nil {
			for _, status := range manager.Statuses() {
				for _, host := range grant.Domains {
					if status.State != "released" && slices.Contains(status.Domains, host) && status.OwnerID != grant.OwnerID {
						return nil, errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
					}
				}
			}
		}
		return map[string]bool{"granted": true}, d.relay.Grant(grant)
	case "certificate.relay_revoke":
		var input struct {
			OwnerID string `json:"ownerId"`
			ID      string `json:"id"`
		}
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		return map[string]bool{"revoked": true}, d.relay.Revoke(input.OwnerID, input.ID)
	case "certificate.add_gateway":
		var gateway Gateway
		if strictDecode(params, &gateway) != nil || gateway.RelayAddress == "" {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		d.configMu.Lock()
		defer d.configMu.Unlock()
		d.mu.RLock()
		config := d.config
		d.mu.RUnlock()
		for _, previous := range config.Gateways {
			if previous.ID == gateway.ID {
				if previous != gateway {
					return nil, errors.New("CERTIFICATE_GATEWAY_MIGRATION_REQUIRED")
				}
				return map[string]bool{"configured": true}, nil
			}
		}
		config.Gateways = append(slices.Clone(config.Gateways), gateway)
		return map[string]bool{"configured": true}, d.configureLocked(config)
	case "certificate.release":
		var input struct {
			OwnerID string `json:"ownerId"`
			ID      string `json:"id"`
		}
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		d.mu.RLock()
		manager := d.manager
		d.mu.RUnlock()
		if manager == nil {
			return nil, errors.New("CERTIFICATE_PLUGIN_NOT_CONFIGURED")
		}
		return manager.Release(ctx, input.OwnerID, input.ID)
	}
	return nil, errors.New("CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED")
}
