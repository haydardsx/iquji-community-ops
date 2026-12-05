package application

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 接管保留每个入口原有材料；多个入口原证书不同时也能精确回退。
func (r *Runtime) adoptExistingCertificateMaterial(ctx context.Context, client *ssh.Client, in PluginExecutionInput, certificate, request domain.Object) error {
	domains := objectStringSlice(certificate["domains"])
	current, err := readExistingCertificateMaterial(ctx, client, domains)
	if err != nil {
		return err
	}
	if len(current.CertificatePEM) == 0 {
		if certificate["status"] == "valid" || stringValue(certificate["expiresAt"]) != "" {
			return errors.New("CERTIFICATE_ADOPTION_MATERIAL_REQUIRED")
		}
		return nil
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	previous := map[string]certplugin.Material{stringValue(in.Server["id"]): current}
	for _, serverID := range objectStringSlice(request["gatewayIds"]) {
		if serverID == in.Server["id"] {
			continue
		}
		server := findObject(state.Servers, serverID)
		secret, ok := r.serverSSHSecretMaterial(ctx, state, server)
		if !ok {
			return errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
		}
		peer, err := sshClient(ctx, server, secret)
		if err != nil {
			return errors.New("CERTIFICATE_SSH_UNAVAILABLE")
		}
		material, readErr := readExistingCertificateMaterial(ctx, peer, domains)
		peer.Close()
		if readErr != nil {
			return readErr
		}
		if len(material.CertificatePEM) == 0 && certificate["status"] == "valid" {
			return errors.New("CERTIFICATE_ADOPTION_MATERIAL_REQUIRED")
		}
		previous[serverID] = material
	}
	_, err = pluginRPC(ctx, client, in, "certificate.adopt", domain.Object{"request": request, "certificatePEM": string(current.CertificatePEM), "keyPEM": string(current.KeyPEM), "previousGateways": previous})
	return err
}

func readExistingCertificateMaterial(ctx context.Context, client *ssh.Client, domains []string) (certplugin.Material, error) {
	// 材料从受限文件经 SSH 交付实例 socket，不进入资产、日志或任务结果。
	content, err := remoteOutput(ctx, client, "if test -f "+shellQuote(traefikRemoteRoot+"/acme/acme.json")+"; then cat "+shellQuote(traefikRemoteRoot+"/acme/acme.json")+"; else printf '{}'; fi")
	if err != nil {
		return certplugin.Material{}, errors.New("CERTIFICATE_ADOPTION_READ_FAILED")
	}
	var resolvers map[string]struct {
		Certificates []struct {
			Certificate string `json:"certificate"`
			Key         string `json:"key"`
			Domain      struct {
				Main string   `json:"main"`
				SANs []string `json:"sans"`
			} `json:"domain"`
		} `json:"Certificates"`
	}
	if json.Unmarshal([]byte(content), &resolvers) != nil {
		return certplugin.Material{}, errors.New("CERTIFICATE_ADOPTION_STATE_INVALID")
	}
	for _, resolver := range resolvers {
		for _, item := range resolver.Certificates {
			names := append([]string{item.Domain.Main}, item.Domain.SANs...)
			if !slices.ContainsFunc(domains, func(host string) bool { return !slices.Contains(names, host) }) {
				cert, certErr := base64.StdEncoding.DecodeString(item.Certificate)
				key, keyErr := base64.StdEncoding.DecodeString(item.Key)
				if certErr != nil || keyErr != nil {
					return certplugin.Material{}, errors.New("CERTIFICATE_ADOPTION_STATE_INVALID")
				}
				return certplugin.Material{CertificatePEM: cert, KeyPEM: key}, nil
			}
		}
	}
	return certplugin.Material{}, nil
}
