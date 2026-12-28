package application

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"golang.org/x/crypto/ssh"
)

// 读取外部证书仅用于显式接管操作，普通签发不接触入口的历史私钥。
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
