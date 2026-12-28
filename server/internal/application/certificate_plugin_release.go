package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func certificateReleaseReferences(state domain.State, id string) error {
	if domainAssetHasActiveRoute(state, "certificates", id) || findObjectBy(state.Domains, "certificateId", id) != nil {
		return errors.New("CERTIFICATE_HAS_DOMAIN")
	}
	return nil
}

func (r *Runtime) releasePluginCertificate(ctx context.Context, in PluginExecutionInput, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	certificate := findObject(state.Certificates, id)
	if certificate == nil {
		return nil, errors.New("CERTIFICATE_NOT_FOUND")
	}
	if certificate["signingReleasedOwnerId"] == in.Instance["id"] && stringValue(certificate["signingReleasedAt"]) != "" {
		return domain.Object{"certificate": certificate, "released": true}, nil
	}
	if certificate["signingPluginInstanceId"] != in.Instance["id"] {
		return nil, errors.New("CERTIFICATE_PLUGIN_INSTANCE_MISMATCH")
	}
	if err = certificateReleaseReferences(state, id); err != nil {
		return nil, err
	}
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return nil, errors.New("CERTIFICATE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	if err = assertPluginOwnership(ctx, client, in); err != nil {
		return nil, err
	}
	if _, err = pluginRPC(ctx, client, in, "certificate.release", domain.Object{"id": id, "ownerId": in.Instance["id"]}); err != nil {
		return nil, err
	}
	updated, err := r.updateCertificateState(ctx, id, domain.Object{"signingOwnerId": "", "signingPluginInstanceId": "", "signingReleasedOwnerId": in.Instance["id"], "signingReleasedAt": domain.Now(), "renewalStatus": "stopped"})
	return domain.Object{"certificate": updated, "released": err == nil}, err
}
