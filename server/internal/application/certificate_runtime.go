package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// VerifyCertificate 通过签发实例请求 HTTP-01 验证，并读取签发结果。
func (r *Runtime) VerifyCertificate(ctx context.Context, id string) (map[string]any, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if !legacyCapabilityEnabled(state, "certificate-http01") {
		return nil, errors.New("PLUGIN_PACKAGE_NOT_FOUND")
	}
	certificate := findObject(state.Certificates, id)
	if certificate == nil {
		return nil, errors.New("CERTIFICATE_NOT_FOUND")
	}
	if stringValue(certificate["signingReleasedAt"]) != "" {
		return nil, errors.New("CERTIFICATE_OWNER_RELEASED")
	}
	if !supportedManagedCertificate(certificate) {
		return nil, errors.New("CERTIFICATE_ISSUER_UNSUPPORTED")
	}
	for _, serverID := range certificateHTTP01GatewayServerIDs(state, certificate) {
		if err := r.ensureNoSwarmMaintenance(ctx, serverID); err != nil {
			return nil, err
		}
	}
	if stringValue(certificate["signingPluginInstanceId"]) == "" {
		return nil, errors.New("CERTIFICATE_PLUGIN_INSTANCE_INVALID")
	}
	return r.verifyPluginCertificate(ctx, state, certificate)
}

func (r *Runtime) updateCertificateState(ctx context.Context, id string, patch domain.Object) (domain.Object, error) {
	result := domain.Object{}
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		item := findObject(state.Certificates, id)
		if item == nil {
			return errors.New("CERTIFICATE_NOT_FOUND")
		}
		for key, value := range patch {
			item[key] = value
		}
		item["updatedAt"] = domain.Now()
		updateStateObject(&state.Certificates, id, item)
		result = cloneObject(item)
		return nil
	})
	return result, err
}
