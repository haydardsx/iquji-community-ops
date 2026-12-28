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
	if err := validateCertificatePluginOwner(state, certificate, certificate); err != nil {
		return err
	}
	return validateCertificateHTTP01GatewayPreflight(state, certificate)
}

// HTTP-01 的挑战入口由证书资产关联的服务器提供。此处先检查平台登记的实例，
// 远端状态会在签发任务执行时再次核验。
func validateCertificateHTTP01GatewayPreflight(state domain.State, certificate domain.Object) error {
	serverIDs := certificateHTTP01GatewayServerIDs(state, certificate)
	if len(serverIDs) == 0 {
		return errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
	}
	for _, serverID := range serverIDs {
		if !certificateGatewayRegistered(state, serverID) {
			return errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
		}
	}
	// 验证入口、签发实例和 Ops 域名关联必须指向同一台服务器。
	owner := findObject(state.PluginInstances, stringValue(certificate["signingPluginInstanceId"]))
	if len(serverIDs) != 1 || owner["serverId"] != serverIDs[0] {
		return errors.New("CERTIFICATE_LOCAL_ENTRY_REQUIRED")
	}
	hosts := objectStringSlice(certificate["domains"])
	if len(hosts) == 0 {
		return errors.New("CERTIFICATE_DOMAIN_REQUIRED")
	}
	for _, host := range hosts {
		item := findObjectBy(state.Domains, "name", host)
		if !slices.Contains(objectStringSlice(item["serverIds"]), serverIDs[0]) {
			return errors.New("CERTIFICATE_DOMAIN_SERVER_REQUIRED")
		}
	}
	return nil
}

func certificateGatewayRegistered(state domain.State, serverID string) bool {
	server := findObject(state.Servers, serverID)
	if server == nil || !legacyCapabilityEnabled(state, "gateway") {
		return false
	}
	for _, instance := range state.PluginInstances {
		if instance["pluginId"] != "iquops-tinyslb" || instance["serverId"] != serverID || instance["status"] != "running" {
			continue
		}
		driver := stringValue(objectMapFromAny(instance["config"])["driver"])
		if pluginRequiresApproval(instance) || driver != "traefik" || tinySLBSocket(server) != pluginRemoteRoot(instance)+"/rpc/plugin.sock" {
			return false
		}
		health := stringValue(objectMapFromAny(instance["health"])["status"])
		return health == "healthy"
	}
	return false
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
