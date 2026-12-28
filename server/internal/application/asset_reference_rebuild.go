package application

import (
	"sort"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// assetReferenceRebuildResult 是迁移审计的内部结果。旧模型仍由现有删除保护读取，
// 这里只提供确定性、幂等的统一登记候选，不会自动释放或删除历史引用。
type assetReferenceRebuildResult struct {
	References       []domain.Object
	SourceReferences []domain.Object
	Sources          map[string]int
}

func rebuiltReferenceKey(ref domain.Object) string {
	return strings.Join([]string{
		stringValue(ref["assetKind"]), stringValue(ref["assetId"]),
		stringValue(ref["pluginId"]), stringValue(ref["instanceId"]),
		stringValue(ref["objectId"]), stringValue(ref["purpose"]),
		stringValue(ref["policy"]), stringValue(ref["sourceType"]),
		stringValue(ref["sourceId"]),
	}, "\x00")
}

func referenceIdentityKey(ref domain.Object) string {
	return strings.Join([]string{
		stringValue(ref["assetKind"]), stringValue(ref["assetId"]),
		stringValue(ref["pluginId"]), stringValue(ref["instanceId"]),
		stringValue(ref["objectId"]), stringValue(ref["purpose"]),
		stringValue(ref["policy"]),
	}, "\x00")
}

// rebuildAssetReferences 从登记、插件绑定、活动任务及旧业务模型重建统一引用。
// 每条结果携带来源对象，重复执行只会得到相同顺序和相同内容。
func rebuildAssetReferences(state domain.State) assetReferenceRebuildResult {
	refs := map[string]domain.Object{}
	sourceRefs := map[string]domain.Object{}
	sources := map[string]int{}
	add := func(kind, id, sourceType, sourceID, purpose string) {
		if strings.TrimSpace(kind) == "" || strings.TrimSpace(id) == "" {
			return
		}
		ref := domain.Object{
			"assetKind": kind, "assetId": id,
			"pluginId":   legacyReferenceOwner(sourceType),
			"instanceId": "legacy-rebuild",
			"objectId":   firstNonEmptyString(sourceID, id),
			"purpose":    purpose, "policy": "block",
			"sourceType": sourceType, "sourceId": firstNonEmptyString(sourceID, id),
		}
		key := rebuiltReferenceKey(ref)
		if _, exists := refs[key]; !exists {
			refs[key] = ref
			sources[sourceType]++
		}
		sourceKey := referenceIdentityKey(ref)
		if _, exists := sourceRefs[sourceKey]; !exists {
			sourceRefs[sourceKey] = ref
		}
	}
	addRegistered := func(ref domain.Object, sourceType, sourceID string, independentSource bool) {
		copy := cloneObject(ref)
		copy["sourceType"] = firstNonEmptyString(stringValue(copy["sourceType"]), sourceType)
		copy["sourceId"] = firstNonEmptyString(stringValue(copy["sourceId"]), sourceID, stringValue(copy["objectId"]), stringValue(copy["instanceId"]))
		if stringValue(copy["assetKind"]) == "" || stringValue(copy["assetId"]) == "" {
			return
		}
		key := rebuiltReferenceKey(copy)
		if _, exists := refs[key]; !exists {
			refs[key] = copy
			sources[stringValue(copy["sourceType"])]++
		}
		if independentSource {
			sourceKey := referenceIdentityKey(copy)
			if _, exists := sourceRefs[sourceKey]; !exists {
				sourceRefs[sourceKey] = copy
			}
		}
	}

	for _, ref := range state.AssetReferences {
		addRegistered(ref, "registered", firstNonEmptyString(stringValue(ref["objectId"]), stringValue(ref["instanceId"])), false)
	}
	for _, instance := range state.PluginInstances {
		for _, field := range []string{"hostBindings", "retainedBindings"} {
			for _, ref := range instanceReferences(state, instance, pluginBindings(instance[field])) {
				addRegistered(ref, "plugin_instance", stringValue(instance["id"]), true)
			}
		}
	}
	for _, task := range state.Tasks {
		if !domain.IsTaskActive(task.Status) {
			continue
		}
		steps := append([]domain.Object{task.Payload}, objectSlice(objectMapFromAny(task.Payload["plan"])["plugins"])...)
		for _, step := range steps {
			for _, binding := range pluginBindings(step["hostBindings"]) {
				kind, id := binding.AssetKind, binding.AssetID
				if binding.SecretRef != "" {
					kind = "secret_asset"
					id = stringValue(findObjectBy(state.SecretAssets, "secretRef", binding.SecretRef)["id"])
				}
				if id == "" {
					continue
				}
				manifest := objectMapFromAny(objectMapFromAny(step["packageSnapshot"])["manifest"])
				ref := domain.Object{"assetKind": kind, "assetId": id, "pluginId": firstNonEmptyString(stringValue(manifest["id"]), stringValue(objectMapFromAny(step["packageSnapshot"])["id"])), "instanceId": step["instanceId"], "objectId": task.ID, "purpose": binding.Name, "policy": "block", "sourceType": "active_task", "sourceId": task.ID}
				addRegistered(ref, "active_task", task.ID, true)
			}
		}
	}

	for _, deployment := range state.Applications {
		id := firstNonEmptyString(stringValue(deployment["parentApplicationId"]), stringValue(deployment["id"]))
		add("application", id, "legacy_application", stringValue(deployment["id"]), "deployment")
		add("project", stringValue(deployment["projectId"]), "legacy_application", stringValue(deployment["id"]), "deployment-project")
		collectLegacyDeploymentServers(add, deployment, "legacy_application", stringValue(deployment["id"]))
		collectLegacySecretReferences(add, state, deployment, "legacy_application", stringValue(deployment["id"]))
	}
	for _, server := range state.Servers {
		for _, assetID := range objectStringSlice(server["secretAssetIds"]) {
			add("secret_asset", assetID, "legacy_server", stringValue(server["id"]), "server-credential")
		}
	}
	for _, account := range state.CertificateAccounts {
		for _, binding := range pluginBindings(account["hostBindings"]) {
			assetID := stringValue(findObjectBy(state.SecretAssets, "secretRef", binding.SecretRef)["id"])
			add("secret_asset", assetID, "legacy_certificate_account", stringValue(account["id"]), binding.Name)
		}
	}
	for _, config := range state.ApplicationDeploymentConfigs {
		owner := stringValue(config["applicationId"])
		add("application", owner, "legacy_deployment_config", owner, "deployment-config")
		collectLegacyDeploymentServers(add, config, "legacy_deployment_config", owner)
		collectLegacySecretReferences(add, state, config, "legacy_deployment_config", owner)
	}
	for _, instance := range state.ApplicationInstances {
		owner := stringValue(instance["applicationId"])
		add("application", owner, "legacy_application_instance", stringValue(instance["id"]), "runtime-instance")
		add("server", stringValue(instance["serverId"]), "legacy_application_instance", stringValue(instance["id"]), "runtime-instance")
	}
	for _, route := range state.GatewayRoutes {
		add("application", route.ApplicationID, "gateway_route", route.ID, "gateway-application")
		add("server", route.ServerID, "gateway_route", route.ID, "gateway-server")
		for _, id := range route.ReferencedDomains() {
			add("domain", id, "gateway_route", route.ID, "gateway-domain")
		}
	}
	for _, plan := range state.ReleasePlans {
		owner := stringValue(plan["applicationId"])
		add("application", owner, "legacy_release_plan", stringValue(plan["id"]), "release-plan")
		add("project", stringValue(plan["projectId"]), "legacy_release_plan", stringValue(plan["id"]), "release-plan-project")
		collectLegacyDeploymentServers(add, plan, "legacy_release_plan", stringValue(plan["id"]))
		collectLegacySecretReferences(add, state, plan, "legacy_release_plan", stringValue(plan["id"]))
	}
	for _, run := range state.JenkinsReleaseRuns {
		owner := stringValue(run["applicationId"])
		add("application", owner, "legacy_jenkins_run", stringValue(run["id"]), "jenkins-release")
		add("release_plan", stringValue(run["releasePlanId"]), "legacy_jenkins_run", stringValue(run["id"]), "jenkins-release")
		add("server", stringValue(run["buildServerId"]), "legacy_jenkins_run", stringValue(run["id"]), "jenkins-build")
	}
	for _, tunnel := range state.FrpTunnels {
		add("server", tunnel.ServerID, "frp_tunnel", tunnel.ID, "tunnel-server")
		add("server", tunnel.GatewayServerID, "frp_tunnel", tunnel.ID, "tunnel-gateway")
	}
	for _, run := range state.FrpTunnelRuns {
		add("server", run.ServerID, "frp_tunnel_run", run.ID, "tunnel-run")
		add("server", run.GatewayServerID, "frp_tunnel_run", run.ID, "tunnel-gateway")
		add("secret_asset", stringValue(findObjectBy(state.SecretAssets, "secretRef", run.TokenSecretRef)["id"]), "frp_tunnel_run", run.ID, "tunnel-token")
	}
	for _, domainAsset := range state.Domains {
		id := stringValue(domainAsset["id"])
		redirects := append([]domain.Object{objectMapFromAny(domainAsset["redirect"])}, objectMapFromAny(objectMapFromAny(domainAsset["redirectRuntime"])["lastApplied"]))
		for _, redirect := range redirects {
			add("domain", stringValue(redirect["targetDomainId"]), "legacy_domain_redirect", id, "redirect-target")
			add("server", stringValue(redirect["gatewayServerId"]), "legacy_domain_redirect", id, "redirect-gateway")
		}
	}
	for _, ingress := range state.Ingresses {
		for _, id := range objectStringSlice(ingress["serverIds"]) {
			add("server", id, "legacy_ingress", stringValue(ingress["id"]), "certificate-ingress")
		}
	}

	result := make([]domain.Object, 0, len(refs))
	for _, ref := range refs {
		result = append(result, ref)
	}
	sort.Slice(result, func(i, j int) bool { return rebuiltReferenceKey(result[i]) < rebuiltReferenceKey(result[j]) })
	sourceReferences := make([]domain.Object, 0, len(sourceRefs))
	for _, ref := range sourceRefs {
		sourceReferences = append(sourceReferences, ref)
	}
	sort.Slice(sourceReferences, func(i, j int) bool {
		return referenceIdentityKey(sourceReferences[i]) < referenceIdentityKey(sourceReferences[j])
	})
	return assetReferenceRebuildResult{References: result, SourceReferences: sourceReferences, Sources: sources}
}

func collectLegacyDeploymentServers(add func(string, string, string, string, string), value domain.Object, sourceType, sourceID string) {
	for _, key := range []string{"buildServerId", "deploymentManagerServerId"} {
		add("server", stringValue(value[key]), sourceType, sourceID, key)
	}
	for _, service := range objectSlice(value["services"]) {
		add("server", stringValue(service["serverId"]), sourceType, sourceID, "swarm-service")
	}
	for _, service := range objectSlice(value["services"]) {
		add("server", stringValue(service["serverId"]), sourceType, sourceID, "generation-service")
	}
	for _, field := range []string{"runtimeSnapshot", "configSnapshot", "buildSnapshot", "generation", "deploymentGenerations", "current", "previous", "pending"} {
		nested := objectMapFromAny(value[field])
		if len(nested) > 0 {
			collectLegacyDeploymentServers(add, nested, sourceType, sourceID)
		}
	}
}

func legacyReferenceOwner(sourceType string) string {
	switch sourceType {
	case "frp_tunnel", "frp_tunnel_run":
		return legacyCapabilityOwner["tunnel-server"]
	case "legacy_domain_redirect", "gateway_route":
		return legacyCapabilityOwner["gateway"]
	case "legacy_ingress":
		return legacyCapabilityOwner["certificate-http01"]
	case "legacy_certificate_account":
		return legacyCapabilityOwner["certificate-http01"]
	default:
		return legacyCapabilityOwner["application-deployment"]
	}
}

func collectLegacySecretReferences(add func(string, string, string, string, string), state domain.State, value domain.Object, sourceType, sourceID string) {
	var walk func(any)
	walk = func(raw any) {
		switch item := raw.(type) {
		case domain.Object:
			for key, value := range item {
				if strings.EqualFold(key, "secretRef") || strings.HasSuffix(strings.ToLower(key), "secretref") {
					secretID := stringValue(findObjectBy(state.SecretAssets, "secretRef", stringValue(value))["id"])
					add("secret_asset", secretID, sourceType, sourceID, "secret-binding")
				}
				walk(value)
			}
		case map[string]any:
			walk(domain.Object(item))
		case []domain.Object:
			for _, value := range item {
				walk(value)
			}
		case []any:
			for _, value := range item {
				walk(value)
			}
		}
	}
	walk(value)
}

// auditAssetReferenceRebuild 只读比较登记、独立重建来源和现有删除、迁移保护。
// 等价字段仅覆盖资产引用决策，运行环境卸载和远端实时校验仍须保留原保护。
func auditAssetReferenceRebuild(state domain.State) domain.Object {
	rebuilt := rebuildAssetReferences(state)
	guards := auditLegacyAssetGuards(state, rebuilt)
	missingReferences := unmatchedReferenceRecords(rebuilt.SourceReferences, state.AssetReferences)
	staleReferences := unmatchedReferenceRecords(state.AssetReferences, rebuilt.SourceReferences)
	oldTargets := map[string]bool{}
	for _, ref := range state.AssetReferences {
		oldTargets[stringValue(ref["assetKind"])+"\x00"+stringValue(ref["assetId"])] = true
	}
	newTargets := map[string]bool{}
	for _, ref := range rebuilt.References {
		newTargets[stringValue(ref["assetKind"])+"\x00"+stringValue(ref["assetId"])] = true
	}
	missing, extra := []string{}, []string{}
	for key := range newTargets {
		if !oldTargets[key] {
			missing = append(missing, key)
		}
	}
	for key := range oldTargets {
		if !newTargets[key] {
			extra = append(extra, key)
		}
	}
	legacyTargets := guards.LegacyTargets
	legacyMissing, legacyStale := []string{}, []string{}
	for key := range newTargets {
		if !legacyTargets[key] {
			legacyMissing = append(legacyMissing, key)
		}
	}
	for key := range legacyTargets {
		if !newTargets[key] {
			legacyStale = append(legacyStale, key)
		}
	}
	sort.Strings(missing)
	sort.Strings(extra)
	sort.Strings(legacyMissing)
	sort.Strings(legacyStale)
	return domain.Object{
		"registered": len(state.AssetReferences), "rebuilt": len(rebuilt.References), "sources": rebuilt.Sources,
		"missingTargets": missing, "staleTargets": extra,
		"legacyMissingTargets": legacyMissing, "legacyStaleTargets": legacyStale,
		"missingReferences": missingReferences, "staleReferences": staleReferences,
		"legacyGuardChecks": guards.Checks, "legacyGuardMismatches": guards.Mismatches,
		"legacyRuntimeGuardChecks": guards.RuntimeChecks,
		"equivalenceScope":         "asset-delete-and-move", "legacyGuardsRemovable": false,
		"uncomparedLegacyGuards": []string{"docker.uninstall", "jenkins.uninstall", "swarm.uninstall", "frps.uninstall", "gateway.remote-identity", "swarm.remote-workloads", "frps.remote-clients"},
		"equivalent":             len(missing) == 0 && len(extra) == 0 && len(legacyMissing) == 0 && len(legacyStale) == 0 && len(missingReferences) == 0 && len(staleReferences) == 0 && len(guards.Mismatches) == 0,
	}
}

func unmatchedReferenceRecords(expected, actual []domain.Object) []domain.Object {
	available := map[string]int{}
	for _, ref := range actual {
		available[referenceIdentityKey(ref)]++
	}
	missing := []domain.Object{}
	for _, ref := range expected {
		key := referenceIdentityKey(ref)
		if available[key] > 0 {
			available[key]--
			continue
		}
		missing = append(missing, cloneObject(ref))
	}
	sort.Slice(missing, func(i, j int) bool {
		return referenceIdentityKey(missing[i]) < referenceIdentityKey(missing[j])
	})
	return missing
}
