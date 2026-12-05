package application

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 旧账户只由受限 ACME 文件读取，通过 stdin 交付认证实例 socket，不写入任务。
func handoverLegacyAccount(ctx context.Context, client *ssh.Client, p certificateHandoverPlan, operation string) (domain.Object, error) {
	raw, err := remoteOutput(ctx, client, "if test -f "+shellQuote(traefikRemoteRoot+"/acme/acme.json")+"; then cat "+shellQuote(traefikRemoteRoot+"/acme/acme.json")+"; else printf '{}'; fi")
	if err != nil {
		return nil, errors.New("CERTIFICATE_ADOPTION_READ_FAILED")
	}
	return decodeHandoverLegacyAccount([]byte(raw), p, operation)
}

func decodeHandoverLegacyAccount(raw []byte, p certificateHandoverPlan, operation string) (domain.Object, error) {
	var resolvers map[string]struct {
		Account struct {
			Email        string
			PrivateKey   []byte
			Registration struct {
				URI  string `json:"uri"`
				Body struct {
					Status  string   `json:"status"`
					Contact []string `json:"contact"`
				} `json:"body"`
			}
		}
		Certificates []struct {
			Domain struct {
				Main string   `json:"main"`
				SANs []string `json:"sans"`
			} `json:"domain"`
		}
	}
	if json.Unmarshal(raw, &resolvers) != nil {
		return nil, errors.New("CERTIFICATE_ADOPTION_STATE_INVALID")
	}
	authority, err := certificateAuthorityConfig(objectMapFromAny(p.instance["config"]))
	if err != nil {
		return nil, err
	}
	var selected *certplugin.AccountAdoption
	for _, resolver := range resolvers {
		used := false
		for _, material := range resolver.Certificates {
			names := append([]string{material.Domain.Main}, material.Domain.SANs...)
			for _, certificate := range p.certificates {
				if slices.ContainsFunc(objectStringSlice(certificate["domains"]), func(host string) bool { return slices.Contains(names, host) }) {
					used = true
				}
			}
		}
		if !used {
			continue
		}
		account := resolver.Account
		if account.Registration.Body.Status != "valid" || len(account.PrivateKey) == 0 || account.Registration.URI == "" || account.Email != authority.Email {
			return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_INVALID")
		}
		if len(account.Registration.Body.Contact) > 0 && !slices.Equal(account.Registration.Body.Contact, []string{"mailto:" + account.Email}) {
			return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH")
		}
		candidate := certplugin.AccountAdoption{HandoverID: operation, DirectoryURL: authority.DirectoryURL, Email: account.Email, URI: account.Registration.URI, PrivateKey: account.PrivateKey}
		if selected != nil && !reflect.DeepEqual(*selected, candidate) {
			return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_CONFLICT")
		}
		selected = &candidate
	}
	if selected == nil {
		return nil, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_REQUIRED")
	}
	return pluginObject(selected), nil
}
