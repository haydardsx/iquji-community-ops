package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func (r *Runtime) executeCertificateHandover(ctx context.Context, task domain.Task) (message string, resultErr error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	p := certificateHandoverPlan{server: findObject(state.Servers, task.TargetID), instance: findObject(state.PluginInstances, stringValue(task.Payload["pluginInstanceId"])), certificates: objectSlice(task.Payload["originalCertificates"])}
	if p.server == nil || p.instance == nil || len(p.certificates) == 0 {
		return "", errors.New("CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED")
	}
	client, err := r.certificateHandoverClient(ctx, state, p)
	if err != nil {
		return "", err
	}
	defer client.Close()
	unlock, err := lockGatewayMutation(ctx, client)
	if err != nil {
		return "", err
	}
	defer unlock()
	directory := "/opt/iquops/maintenance/certificate-handover/" + task.ID
	config := domain.Object{"service": r.Config.TraefikService, "responderUrl": "http://" + certificateResponderAlias(p.server) + ":9180", "id": task.ID, "directory": directory, "socket": pluginRemoteRoot(p.instance) + "/rpc/plugin.sock", "certificateIds": p.ids(), "domains": certificateHandoverDomains(p), "remoteRevision": task.Payload["remoteRevision"]}
	checkpoint, err := handoverRemote(ctx, client, "status", config)
	if err != nil {
		return "", err
	}
	if checkpoint["phase"] == "completed" {
		_ = r.markCertificateHandover(ctx, task, false)
		return "网关证书负责人已接管，原指纹保持不变", nil
	}
	if checkpoint["phase"] == "prepared" || checkpoint["phase"] == "switching" || checkpoint["phase"] == "restoring" {
		recovery, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		if _, err = handoverRemote(recovery, client, "rollback", config); err != nil {
			return "", errors.New("CERTIFICATE_HANDOVER_RECOVERY_REQUIRED")
		}
		if err = r.restoreHandoverOwners(recovery, task, p); err != nil {
			return "", err
		}
		return "", errors.New("CERTIFICATE_HANDOVER_ROLLED_BACK")
	}
	if checkpoint["phase"] == "rolled_back" {
		if err = r.restoreHandoverOwners(ctx, task, p); err != nil {
			return "", err
		}
		return "", errors.New("CERTIFICATE_HANDOVER_ROLLED_BACK")
	}
	current, err := certificateHandoverScope(state, task.TargetID, stringValue(p.instance["id"]))
	if err != nil {
		return "", err
	}
	if err = r.inspectCertificateHandover(ctx, client, &current); err != nil {
		return "", err
	}
	if current.revision != task.Payload["revision"] {
		return "", errors.New("CERTIFICATE_HANDOVER_REVISION_CHANGED")
	}
	p = current
	if err = remoteRun(ctx, client, "umask 077; mkdir -p "+shellQuote(directory)+"; chmod 700 "+shellQuote(directory)); err != nil {
		return "", errors.New("CERTIFICATE_HANDOVER_BACKUP_FAILED")
	}
	if err = writeRemoteFile(ctx, client, directory+"/runner.py", certificateHandoverRemote); err != nil {
		return "", errors.New("CERTIFICATE_HANDOVER_BACKUP_FAILED")
	}
	if _, err = handoverRemote(ctx, client, "prepare", config); err != nil {
		return "", err
	}
	if err = r.markCertificateHandover(ctx, task, true); err != nil {
		return "", err
	}
	committed := false
	defer func() {
		if committed {
			return
		}
		recovery, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		checkpoint, rollbackErr := handoverRemote(recovery, client, "rollback", config)
		if rollbackErr != nil {
			resultErr = errors.New("CERTIFICATE_HANDOVER_RECOVERY_REQUIRED")
			return
		}
		if checkpoint["phase"] == "completed" {
			message = "网关证书负责人已接管，原指纹保持不变"
			resultErr = nil
			_ = r.markCertificateHandover(recovery, task, false)
			return
		}
		if checkpoint["phase"] != "rolled_back" {
			resultErr = errors.New("CERTIFICATE_HANDOVER_RECOVERY_REQUIRED")
			return
		}
		if rollbackErr := r.restoreHandoverOwners(recovery, task, p); rollbackErr != nil {
			resultErr = rollbackErr
		}
		if checkpoint["budgetExceeded"] == true {
			resultErr = errors.New("CERTIFICATE_HANDOVER_RECOVERY_BUDGET_EXCEEDED")
		}
	}()
	account, err := handoverLegacyAccount(ctx, client, p, task.ID)
	if err != nil {
		return "", err
	}
	if _, err = pluginRPC(ctx, client, p.pluginInput(), "certificate.handover_account", account); err != nil {
		return "", err
	}
	provider, err := remoteGatewayProvider(client, p.server)
	if err != nil {
		return "", err
	}
	before, err := provider.Status(ctx)
	if err != nil {
		return "", err
	}
	if err = verifyHandoverGatewayHealth(before); err != nil {
		return "", err
	}
	materials := map[string]certplugin.Material{}
	fingerprints := map[string]string{}
	// 先交付同一张现有证书；此步骤不改旧签发器，也不申请新证书。
	for _, certificate := range p.certificates {
		material, readErr := readExistingCertificateMaterial(ctx, client, objectStringSlice(certificate["domains"]))
		if readErr != nil {
			return "", readErr
		}
		if len(material.CertificatePEM) == 0 {
			return "", errors.New("CERTIFICATE_ADOPTION_MATERIAL_REQUIRED")
		}
		materials[stringValue(certificate["id"])] = material
		for _, host := range objectStringSlice(certificate["domains"]) {
			status, bindErr := provider.BindCertificate(ctx, gateway.CertificateBinding{Domain: host, CertPEM: string(material.CertificatePEM), KeyPEM: string(material.KeyPEM)})
			if bindErr != nil {
				return "", bindErr
			}
			fingerprints[host] = status.Fingerprint
		}
	}
	r.appendRuntimeMessage(task, "certificate", "handover", "info", "原证书已预置，开始在两分钟维护预算内切换签发负责人")
	// 远端守护在第85秒启动回退；桌面退出或 Worker 重启都不会取消该保障。
	if _, err = handoverRemote(ctx, client, "cutover", config); err != nil {
		return "", err
	}
	forward, cancel := context.WithTimeout(ctx, 65*time.Second)
	defer cancel()
	if err = waitHandoverGateway(forward, client, r, p, provider, before, fingerprints); err != nil {
		return "", err
	}
	for index, certificate := range p.certificates {
		material := materials[stringValue(certificate["id"])]
		_, err = pluginRPC(forward, client, p.pluginInput(), "certificate.adopt", domain.Object{"handoverId": task.ID, "request": p.requests()[index], "certificatePEM": string(material.CertificatePEM), "keyPEM": string(material.KeyPEM)})
		if err != nil {
			return "", err
		}
	}
	if _, err = pluginRPC(forward, client, p.pluginInput(), "certificate.handover_commit", domain.Object{"id": task.ID, "certificateIds": p.ids()}); err != nil {
		return "", err
	}
	if err = r.Store.MutateState(forward, func(current *domain.State) error {
		for _, original := range p.certificates {
			certificate := findObject(current.Certificates, stringValue(original["id"]))
			if certificate == nil || routeRevision(certificate) != routeRevision(original) {
				return errors.New("CERTIFICATE_HANDOVER_REVISION_CHANGED")
			}
		}
		for _, original := range p.certificates {
			certificate := findObject(current.Certificates, stringValue(original["id"]))
			certificate["signingPluginInstanceId"], certificate["signingOwnerId"], certificate["signingHandoverId"] = p.instance["id"], p.instance["id"], task.ID
			certificate["issuer"], certificate["renewalStatus"], certificate["lastVerifiedAt"] = "acme", "managed", domain.Now()
			certificate["fingerprint"] = fingerprints[objectStringSlice(certificate["domains"])[0]]
		}
		return nil
	}); err != nil {
		return "", err
	}
	if _, err = handoverRemote(forward, client, "finish", config); err != nil {
		return "", err
	}
	committed = true
	_ = r.markCertificateHandover(ctx, task, false)
	return "网关证书负责人已接管，原指纹保持不变", nil
}

func (r *Runtime) restoreHandoverOwners(ctx context.Context, task domain.Task, p certificateHandoverPlan) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		for _, original := range p.certificates {
			current := findObject(state.Certificates, stringValue(original["id"]))
			if current == nil || current["signingHandoverId"] != task.ID {
				continue
			}
			for _, key := range []string{"signingPluginInstanceId", "signingOwnerId", "signingHandoverId", "issuer", "renewalStatus", "lastVerifiedAt", "fingerprint"} {
				if value, ok := original[key]; ok {
					current[key] = value
				} else {
					delete(current, key)
				}
			}
		}
		server := findObject(state.Servers, task.TargetID)
		if server != nil && server["certificateHandoverRecoveryOperationId"] == task.ID {
			delete(server, "certificateHandoverRecoveryOperationId")
		}
		return nil
	})
}

func certificateHandoverDomains(p certificateHandoverPlan) []string {
	values := []string{}
	for _, certificate := range p.certificates {
		values = append(values, objectStringSlice(certificate["domains"])...)
	}
	return values
}
