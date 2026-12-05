package application

import (
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 页面与 MCP 只传资产 ID；签发域名和网关必须来自实例获准管理的领域资产。
func validateCertificatePluginAction(state domain.State, instance domain.Object, input PluginOperationInput) error {
	if instance["pluginId"] != "iquops-cert" || input.PluginAction != "request" && input.PluginAction != "release" {
		return nil
	}
	certificate := findObject(state.Certificates, stringValue(input.Arguments["certificateId"]))
	if certificate == nil {
		return errors.New("CERTIFICATE_NOT_FOUND")
	}
	if input.PluginAction == "release" && certificate["signingReleasedOwnerId"] == instance["id"] && stringValue(certificate["signingReleasedAt"]) != "" {
		return nil
	}
	if certificate["signingPluginInstanceId"] != instance["id"] {
		return errors.New("CERTIFICATE_PLUGIN_INSTANCE_MISMATCH")
	}
	if instance["status"] != "running" {
		return errors.New("CERTIFICATE_PLUGIN_NOT_RUNNING")
	}
	if input.PluginAction == "release" {
		return certificateReleaseReferences(state, stringValue(certificate["id"]))
	}
	return validateCertificatePluginOwner(state, certificate, certificate)
}

func certificateAssetOperationActive(state domain.State, id string) error {
	for _, task := range state.Tasks {
		if !domain.IsTaskActive(task.Status) {
			continue
		}
		if task.Action == string(certificateHandoverAction) && slices.Contains(objectStringSlice(task.Payload["certificateIds"]), id) {
			return errors.New("CERTIFICATE_OPERATION_ACTIVE")
		}
		if task.TargetKind == "certificate" && task.TargetID == id || task.Action == "invoke_plugin_action" && (task.Payload["pluginAction"] == "request" || task.Payload["pluginAction"] == "release") && objectMapFromAny(task.Payload["arguments"])["certificateId"] == id {
			return errors.New("CERTIFICATE_OPERATION_ACTIVE")
		}
	}
	return nil
}

func validateCertificateOwnerEntryChange(state domain.State, collection string, previous, next domain.Object) error {
	if previous == nil || collection != "resolvers" && collection != "ingresses" {
		return nil
	}
	field := "ingressId"
	if collection == "ingresses" {
		field = "serverIds"
	}
	if routeRevision(previous[field]) == routeRevision(next[field]) {
		return nil
	}
	for _, certificate := range state.Certificates {
		resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
		used := collection == "resolvers" && resolver["id"] == previous["id"] || collection == "ingresses" && resolver["ingressId"] == previous["id"]
		if !used {
			continue
		}
		if stringValue(certificate["signingOwnerId"]) != "" {
			return errors.New("CERTIFICATE_OWNER_MIGRATION_REQUIRED")
		}
		if err := certificateAssetOperationActive(state, stringValue(certificate["id"])); err != nil {
			return err
		}
	}
	return nil
}
