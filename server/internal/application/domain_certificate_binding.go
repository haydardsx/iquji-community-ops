package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 关联流程只改变证书引用；比较原绑定，避免覆盖另一个页面刚保存的选择。
func (r *Runtime) BindDomainCertificate(ctx context.Context, domainID, certificateID, expectedCertificateID string) (domain.Object, error) {
	var result domain.Object
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		asset := findObject(state.Domains, domainID)
		if asset == nil {
			return errors.New("DOMAIN_NOT_FOUND")
		}
		if stringValue(asset["certificateId"]) == certificateID {
			result = cloneObject(asset)
			return nil
		}
		if stringValue(asset["certificateId"]) != expectedCertificateID {
			return errors.New("DOMAIN_CERTIFICATE_BINDING_CHANGED")
		}
		if certificateID != "" {
			cert := findObject(state.Certificates, certificateID)
			expires, err := time.Parse(time.RFC3339, stringValue(cert["expiresAt"]))
			if cert["status"] != "valid" || err != nil || !expires.After(time.Now()) {
				return errors.New("DOMAIN_CERTIFICATE_NOT_READY")
			}
		}
		next := cloneObject(asset)
		next["certificateId"], next["updatedAt"] = certificateID, domain.Now()
		var err error
		result, err = normalizeDomainAsset("domains", next, *state, asset)
		if err != nil {
			return err
		}
		updateStateObject(&state.Domains, domainID, result)
		state.OperationLogs = append(state.OperationLogs, newOperationLog("bind_domain_certificate", "domain", domainID, "succeeded", "已更新域名证书引用", ""))
		return nil
	})
	return result, err
}
