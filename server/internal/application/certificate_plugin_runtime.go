package application

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 签发实例来自证书资产的显式声明。签发后禁止静默切换负责人。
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
	return nil
}

func certificateRequestPermission(state domain.State, certificate domain.Object) error {
	instance := findObject(state.PluginInstances, stringValue(certificate["signingPluginInstanceId"]))
	if instance["pluginId"] != legacyCapabilityOwner["certificate-http01"] || instance["status"] != "running" || pluginRequiresApproval(instance) || !legacyCapabilityEnabled(state, "certificate-http01") {
		return errors.New("CERTIFICATE_PLUGIN_NOT_RUNNING")
	}
	if !slices.Contains(objectStringSlice(instance["permissions"]), "certificate-request") {
		return errors.New("PLUGIN_PERMISSION_DENIED")
	}
	return nil
}

func (r *Runtime) verifyPluginCertificate(ctx context.Context, state domain.State, certificate domain.Object) (map[string]any, error) {
	if err := validateCertificatePluginOwner(state, certificate, certificate); err != nil {
		return nil, err
	}
	if err := certificateRequestPermission(state, certificate); err != nil {
		return nil, err
	}
	instance := findObject(state.PluginInstances, stringValue(certificate["signingPluginInstanceId"]))
	server := findObject(state.Servers, stringValue(instance["serverId"]))
	if server == nil {
		return nil, errors.New("INGRESS_SERVER_NOT_FOUND")
	}
	if err := r.verifyCertificateHTTP01Gateways(ctx, state, certificate); err != nil {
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
	serverIDs := certificateHTTP01GatewayServerIDs(state, certificate)
	request := domain.Object{"id": certificate["id"], "ownerId": instance["id"], "domains": objectStringSlice(certificate["domains"]), "gatewayIds": serverIDs, "challengeType": "http-01"}
	if stringValue(certificate["signingOwnerId"]) == "" {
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

func certificateHTTP01GatewayServerIDs(state domain.State, certificate domain.Object) []string {
	resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
	if resolver == nil {
		return nil
	}
	ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
	if ingress == nil {
		return nil
	}
	return objectStringSlice(ingress["serverIds"])
}

// 平台登记状态用于操作创建时预检。执行时再向每个实际入口发起状态 RPC，
// 以免审批等待期间网关停止或失联。
func (r *Runtime) verifyCertificateHTTP01Gateways(ctx context.Context, state domain.State, certificate domain.Object) error {
	if err := validateCertificateHTTP01GatewayPreflight(state, certificate); err != nil {
		return err
	}
	for _, serverID := range certificateHTTP01GatewayServerIDs(state, certificate) {
		result, err := r.GatewayHealth(ctx, serverID)
		if err != nil {
			return errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
		}
		status := objectMapFromAny(result["status"])
		if stringValue(status["driver"]) != "traefik" || stringValue(status["lastError"]) != "" {
			return errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
		}
	}
	return nil
}
