package application

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"golang.org/x/crypto/ssh"
)

// 签发负责人来自证书资产的显式声明；旧资产默认继续由原入口续期。
func validateCertificatePluginOwner(state domain.State, certificate, existing domain.Object) error {
	if existing == nil {
		delete(certificate, "signingReleasedAt")
		delete(certificate, "signingReleasedOwnerId")
	} else {
		certificate["signingReleasedAt"] = existing["signingReleasedAt"]
		certificate["signingReleasedOwnerId"] = existing["signingReleasedOwnerId"]
	}
	id := stringValue(certificate["signingPluginInstanceId"])
	if id != "" && stringValue(existing["signingReleasedAt"]) != "" {
		return errors.New("CERTIFICATE_OWNER_RELEASED")
	}
	for _, other := range state.Certificates {
		if other["id"] == certificate["id"] || stringValue(other["signingReleasedAt"]) != "" {
			continue
		}
		for _, host := range objectStringSlice(certificate["domains"]) {
			if slices.Contains(objectStringSlice(other["domains"]), host) && stringValue(other["signingPluginInstanceId"]) != id {
				return errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
			}
		}
	}
	if id == "" {
		if stringValue(existing["signingOwnerId"]) != "" {
			return errors.New("CERTIFICATE_OWNER_MIGRATION_REQUIRED")
		}
		delete(certificate, "signingOwnerId")
		return nil
	}
	instance := findObject(state.PluginInstances, id)
	if instance == nil || instance["pluginId"] != "iquops-cert" {
		return errors.New("CERTIFICATE_PLUGIN_INSTANCE_INVALID")
	}
	if previous := stringValue(existing["signingOwnerId"]); previous != "" && previous != id {
		return errors.New("CERTIFICATE_OWNER_MIGRATION_REQUIRED")
	}
	if stringValue(existing["signingOwnerId"]) != "" && (!slices.Equal(objectStringSlice(existing["domains"]), objectStringSlice(certificate["domains"])) || existing["resolverId"] != certificate["resolverId"]) {
		return errors.New("CERTIFICATE_OWNER_MIGRATION_REQUIRED")
	}
	if existing == nil {
		delete(certificate, "signingOwnerId")
	} else {
		certificate["signingOwnerId"] = existing["signingOwnerId"]
	}
	resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
	ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
	if !slices.Contains(objectStringSlice(ingress["serverIds"]), stringValue(instance["serverId"])) {
		return errors.New("CERTIFICATE_OWNER_GATEWAY_REQUIRED")
	}
	for _, server := range objectStringSlice(ingress["serverIds"]) {
		if server != instance["serverId"] && certificatePluginOnServer(state, server) == nil {
			return errors.New("CERTIFICATE_GATEWAY_RELAY_REQUIRED")
		}
	}

	return nil
}

func (r *Runtime) verifyPluginCertificate(ctx context.Context, state domain.State, certificate domain.Object) (map[string]any, error) {
	if err := validateCertificatePluginOwner(state, certificate, certificate); err != nil {
		return nil, err
	}
	instance := findObject(state.PluginInstances, stringValue(certificate["signingPluginInstanceId"]))
	if instance["status"] != "running" {
		return nil, errors.New("CERTIFICATE_PLUGIN_NOT_RUNNING")
	}
	server := findObject(state.Servers, stringValue(instance["serverId"]))
	if server == nil {
		return nil, errors.New("INGRESS_SERVER_NOT_FOUND")
	}
	if err := r.ensureNoSwarmMaintenance(ctx, stringValue(server["id"])); err != nil {
		return nil, err
	}
	key, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, server, key)
	if err != nil {
		return nil, errors.New("CERTIFICATE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	in := PluginExecutionInput{Instance: instance, Server: server, Manifest: plugins.Manifest{ID: "iquops-cert"}}
	if err = assertPluginOwnership(ctx, client, in); err != nil {
		return nil, err
	}
	resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
	ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
	request := domain.Object{"id": certificate["id"], "ownerId": instance["id"], "domains": objectStringSlice(certificate["domains"]), "gatewayIds": objectStringSlice(ingress["serverIds"]), "challengeType": "http-01"}
	if err = r.prepareCertificateRelays(ctx, state, client, in, certificate, objectStringSlice(ingress["serverIds"])); err != nil {
		return nil, err
	}
	if stringValue(certificate["signingOwnerId"]) == "" {
		if err = r.adoptCertificateOwner(ctx, client, in, certificate, request); err != nil {
			return nil, err
		}
		if _, err = r.updateCertificateState(ctx, stringValue(certificate["id"]), domain.Object{"signingOwnerId": instance["id"]}); err != nil {
			return nil, err
		}
	}
	status, err := pluginRPC(ctx, client, in, "certificate.request", request)
	if err != nil {
		return nil, err
	}
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		if status["state"] == "valid" {
			patch := domain.Object{"issuer": "acme", "caProvider": status["provider"], "status": "valid", "renewalStatus": "managed", "lastVerifiedAt": domain.Now(), "expiresAt": status["expiresAt"], "fingerprint": status["fingerprint"], "lastErrorCode": status["errorCode"], "lastErrorSummary": ""}
			if stringValue(status["errorCode"]) != "" {
				patch["renewalStatus"] = "retrying"
			}
			updated, updateErr := r.updateCertificateState(ctx, stringValue(certificate["id"]), patch)
			if updateErr == nil && stringValue(status["errorCode"]) != "" {
				updateErr = errors.New("CERTIFICATE_PLUGIN_RENEWAL_FAILED")
			}
			return map[string]any{"certificate": updated, "verified": []domain.Object{status}}, updateErr
		}
		if status["state"] == "failed" {
			_, _ = r.updateCertificateState(context.WithoutCancel(ctx), stringValue(certificate["id"]), domain.Object{"status": "failed", "lastErrorCode": status["errorCode"], "renewalStatus": "retrying"})
			return nil, errors.New("CERTIFICATE_PLUGIN_ISSUANCE_FAILED")
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-ticker.C:
		}
		values, readErr := pluginRPC(ctx, client, in, "certificate.status", domain.Object{})
		if readErr != nil {
			return nil, readErr
		}
		status = nil
		for _, item := range objectSlice(values["certificates"]) {
			if item["id"] == certificate["id"] {
				status = item
				break
			}
		}
		if status == nil {
			return nil, errors.New("CERTIFICATE_REMOTE_STATE_MISSING")
		}
	}
}

func (r *Runtime) adoptCertificateOwner(ctx context.Context, client *ssh.Client, in PluginExecutionInput, certificate, request domain.Object) error {
	if err := r.assertCertificateLegacyOwnerStopped(ctx, client); err != nil {
		return err
	}
	return r.adoptExistingCertificateMaterial(ctx, client, in, certificate, request)
}

func (r *Runtime) assertCertificateLegacyOwnerStopped(ctx context.Context, client *ssh.Client) error {
	gateway, err := inspectCertificateTraefik(ctx, client, r.Config.TraefikService)
	if err != nil {
		return errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
	}
	labels := objectMapFromAny(objectMapFromAny(gateway["Spec"])["Labels"])
	if labels["iquops.owner"] != "iquops" || labels["iquops.component"] != "traefik_gateway" {
		return errors.New("CERTIFICATE_TRAEFIK_UNMANAGED")
	}
	container := objectMapFromAny(objectMapFromAny(objectMapFromAny(gateway["Spec"])["TaskTemplate"])["ContainerSpec"])
	if len(objectSlice(container["Configs"])) != 0 {
		return errors.New("CERTIFICATE_OLD_OWNER_MAINTENANCE_REQUIRED")
	}
	for _, mount := range objectSlice(container["Mounts"]) {
		target := stringValue(mount["Target"])
		if target == "/etc/traefik" || strings.HasPrefix(target, "/etc/traefik/") || target == "/traefik.yml" || target == "/traefik.yaml" || target == "/traefik.toml" {
			return errors.New("CERTIFICATE_OLD_OWNER_MAINTENANCE_REQUIRED")
		}
	}
	for _, arg := range objectStringSlice(container["Args"]) {
		if strings.HasPrefix(strings.ToLower(arg), "--certificatesresolvers.") || strings.HasPrefix(strings.ToLower(arg), "--configfile") {
			return errors.New("CERTIFICATE_OLD_OWNER_MAINTENANCE_REQUIRED")
		}
	}
	for _, env := range objectStringSlice(container["Env"]) {
		if strings.HasPrefix(strings.ToUpper(env), "TRAEFIK_CERTIFICATESRESOLVERS_") {
			return errors.New("CERTIFICATE_OLD_OWNER_MAINTENANCE_REQUIRED")
		}
	}
	return nil
}
