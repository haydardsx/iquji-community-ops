package application

import (
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func certificateAuthorityConfig(value domain.Object) (certplugin.Config, error) {
	for key := range value {
		switch key {
		case "provider", "email", "directoryUrl", "termsAccepted", "eabEnabled", "certificateAccountId":
		default:
			return certplugin.Config{}, errors.New("CERTIFICATE_PLUGIN_CONFIG_INVALID")
		}
	}
	// 账户引用仅供宿主追踪归属，远端只接收已批准的签发配置快照。
	config := certplugin.Config{Provider: stringValue(value["provider"]), DirectoryURL: stringValue(value["directoryUrl"]), Email: stringValue(value["email"]), TermsAccepted: value["termsAccepted"] == true, EABEnabled: value["eabEnabled"] == true}
	return config.Normalize()
}

func validateCertificateAuthorityConfig(config domain.Object, bindings []plugins.HostBinding, permissions []string) error {
	authority, err := certificateAuthorityConfig(config)
	if err != nil {
		return err
	}
	if !authority.EABEnabled {
		return nil
	}
	if !slices.Contains(permissions, "certificate-eab") {
		return errors.New("CERTIFICATE_EAB_PERMISSION_REQUIRED")
	}
	for _, name := range []string{"eab-kid", "eab-hmac-key"} {
		if !slices.ContainsFunc(bindings, func(b plugins.HostBinding) bool { return b.Name == name && b.SecretRef != "" }) {
			return errors.New("CERTIFICATE_EAB_SECRET_REQUIRED")
		}
	}
	return nil
}

func certificateConfigurationParameters(in PluginExecutionInput, config domain.Object) (domain.Object, error) {
	result := domain.Object{"config": config, "permissions": in.Permissions}
	if in.Manifest.ID != "iquops-cert" || config["eabEnabled"] != true {
		return result, nil
	}
	if !slices.Contains(in.Permissions, "certificate-eab") {
		return nil, errors.New("CERTIFICATE_EAB_PERMISSION_REQUIRED")
	}
	credentials := certplugin.EABCredentials{}
	for _, binding := range in.HostPolicy.Bindings {
		if binding.Name == "eab-kid" {
			credentials.KID = in.HostPolicy.Secrets[binding.SecretRef]
		}
		if binding.Name == "eab-hmac-key" {
			credentials.HMACKey = in.HostPolicy.Secrets[binding.SecretRef]
		}
	}
	if err := credentials.Validate(); err != nil {
		return nil, err
	}
	result["eab"] = credentials
	return result, nil
}

func certificatePluginRemovalGuard(state domain.State, instance domain.Object) error {
	if instance["pluginId"] != "iquops-cert" {
		return nil
	}
	for _, certificate := range state.Certificates {
		if certificate["signingPluginInstanceId"] == instance["id"] {
			return errors.New("PLUGIN_INSTANCE_IN_USE")
		}
	}
	return nil
}

// 领域资产区分旧入口签发与插件 ACME；具体 CA 由实例配置及签发事实确定。
func supportedManagedCertificate(certificate domain.Object) bool {
	if certificate == nil || certificate["challengeType"] != "http-01" {
		return false
	}
	issuer := stringValue(certificate["issuer"])
	return issuer == "lets_encrypt" || issuer == "acme" && (stringValue(certificate["signingPluginInstanceId"]) != "" || stringValue(certificate["signingReleasedAt"]) != "")
}

func safeCertificatePluginError(code string) bool {
	if len(code) < 13 || len(code) > 100 || code[:12] != "CERTIFICATE_" {
		return false
	}
	for _, ch := range code {
		if ch != '_' && (ch < 'A' || ch > 'Z') && (ch < '0' || ch > '9') {
			return false
		}
	}
	return true
}
