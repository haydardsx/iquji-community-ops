package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestRebuildAssetReferencesCoversLegacySourcesIdempotently(t *testing.T) {
	state := domain.EmptyState()
	state.SecretAssets = []domain.Object{{"id": "secret-eab", "secretRef": "secret-ref"}}
	state.ApplicationAssets = []domain.Object{{"id": "asset-app", "projectId": "project-one", "name": "应用"}}
	state.Applications = []domain.Object{{
		"id": "deployment-one", "parentApplicationId": "asset-app", "projectId": "project-one",
		"deploymentGenerations": domain.Object{"previous": domain.Object{"services": []domain.Object{{"serverId": "server-old"}}}},
	}}
	state.ApplicationDeploymentConfigs = []domain.Object{{
		"applicationId": "deployment-one", "deploymentManagerServerId": "server-manager",
		"buildServerId": "server-build", "sourceConfig": domain.Object{"authSecretRef": "secret-ref"},
		"services": []domain.Object{{"slotKey": "main", "serverId": "server-runtime"}},
	}}
	state.GatewayRoutes = []domain.GatewayRoute{{ID: "route-one", ServerID: "server-old-gateway", GatewayRouteInput: domain.GatewayRouteInput{ApplicationID: "asset-app", DomainIDs: []string{"domain-one"}}, Applied: domain.GatewayRouteRevision{DomainIDs: []string{"domain-old"}}}}
	state.Domains = []domain.Object{{"id": "domain-one", "redirect": domain.Object{"runtimeKind": "swarm", "targetDomainId": "domain-target", "gatewayServerId": "server-gateway"}}}
	state.FrpTunnels = []domain.FrpTunnel{{ID: "tunnel-one", ServerID: "server-frps", GatewayServerID: "server-gateway"}}
	state.AssetReferences = []domain.Object{{"assetKind": "project", "assetId": "project-one", "pluginId": "example", "instanceId": "instance-one", "objectId": "binding-one", "purpose": "explicit", "policy": "block"}}

	first := rebuildAssetReferences(state)
	second := rebuildAssetReferences(state)
	if deploymentDigest(first.References) != deploymentDigest(second.References) {
		t.Fatal("重复重建未保持确定性")
	}
	want := map[string]bool{
		"application\x00asset-app":     true,
		"server\x00server-manager":     true,
		"server\x00server-build":       true,
		"server\x00server-runtime":     true,
		"server\x00server-old":         true,
		"server\x00server-gateway":     true,
		"server\x00server-old-gateway": true,
		"domain\x00domain-one":         true,
		"domain\x00domain-old":         true,
		"domain\x00domain-target":      true,
		"server\x00server-frps":        true,
		"secret_asset\x00secret-eab":   true,
		"project\x00project-one":       true,
	}
	for _, ref := range first.References {
		delete(want, stringValue(ref["assetKind"])+"\x00"+stringValue(ref["assetId"]))
	}
	if len(want) != 0 {
		t.Fatalf("旧模型引用未重建: %#v", want)
	}
	if first.Sources["legacy_deployment_config"] == 0 || first.Sources["legacy_domain_redirect"] == 0 || first.Sources["frp_tunnel"] == 0 {
		t.Fatalf("未记录旧模型来源: %#v", first.Sources)
	}
	for _, ref := range first.References {
		if stringValue(ref["sourceType"]) == "" || stringValue(ref["sourceId"]) == "" {
			t.Fatalf("重建引用缺少来源: %#v", ref)
		}
	}
}

func TestRebuildAssetReferencesLeavesCleanedHistoryUnreferenced(t *testing.T) {
	state := domain.EmptyState()
	result := rebuildAssetReferences(state)
	if len(result.References) != 0 {
		t.Fatalf("已清理历史不应合成引用: %#v", result.References)
	}
	audit := auditAssetReferenceRebuild(state)
	if audit["equivalent"] != true || len(objectStringSlice(audit["missingTargets"])) != 0 {
		t.Fatalf("空历史审计不等价: %#v", audit)
	}
}

func TestAuditAssetReferenceRebuildDetectsMissingLegacyOwnerRecord(t *testing.T) {
	state := domain.EmptyState()
	state.ApplicationAssets = []domain.Object{{"id": "asset-app", "name": "应用"}}
	state.Applications = []domain.Object{{
		"id": "deployment-one", "parentApplicationId": "asset-app",
	}}
	state.AssetReferences = []domain.Object{{
		"assetKind": "application", "assetId": "asset-app", "pluginId": "wrong-owner",
		"instanceId": "wrong-instance", "objectId": "wrong-object", "purpose": "wrong-purpose", "policy": "block",
	}}

	audit := auditAssetReferenceRebuild(state)
	if audit["equivalent"] == true {
		t.Fatalf("相同资产目标不能掩盖错误的引用归属: %#v", audit)
	}
	if len(objectStringSlice(audit["missingTargets"])) != 0 || len(objectStringSlice(audit["legacyMissingTargets"])) != 0 {
		t.Fatalf("该用例的两套目标投影应保持相同: %#v", audit)
	}
	missing := objectSlice(audit["missingReferences"])
	found := false
	for _, ref := range missing {
		if ref["assetKind"] == "application" && ref["assetId"] == "asset-app" &&
			ref["pluginId"] == legacyCapabilityOwner["application-deployment"] && ref["purpose"] == "deployment" {
			found = true
		}
	}
	if !found {
		t.Fatalf("审计必须报告与目标来源对应的缺失引用: %#v", missing)
	}
}

func TestRebuildAssetReferencesIncludesLegacySecretBindings(t *testing.T) {
	state := domain.EmptyState()
	state.SecretAssets = []domain.Object{
		{"id": "ssh-asset", "secretRef": "ssh-ref"},
		{"id": "eab-asset", "secretRef": "eab-ref"},
		{"id": "git-asset", "secretRef": "git-ref"},
	}
	state.Servers = []domain.Object{{"id": "server-one", "secretAssetIds": []string{"ssh-asset"}}}
	state.CertificateAccounts = []domain.Object{{
		"id": "account-one", "hostBindings": []domain.Object{{"name": "eab-kid", "secretRef": "eab-ref"}},
	}}
	state.Applications = []domain.Object{{
		"id": "application-one", "sourceConfig": domain.Object{"authSecretRef": "git-ref"},
	}}

	result := rebuildAssetReferences(state)
	want := map[string]domain.Object{
		"legacy_server\x00ssh-asset":              {"sourceId": "server-one", "purpose": "server-credential", "pluginId": legacyCapabilityOwner["application-deployment"]},
		"legacy_certificate_account\x00eab-asset": {"sourceId": "account-one", "purpose": "eab-kid", "pluginId": legacyCapabilityOwner["certificate-http01"]},
		"legacy_application\x00git-asset":         {"sourceId": "application-one", "purpose": "secret-binding", "pluginId": legacyCapabilityOwner["application-deployment"]},
	}
	for _, ref := range result.References {
		key := stringValue(ref["sourceType"]) + "\x00" + stringValue(ref["assetId"])
		if expected, ok := want[key]; ok {
			if ref["assetKind"] != "secret_asset" || ref["sourceId"] != expected["sourceId"] || ref["purpose"] != expected["purpose"] || ref["pluginId"] != expected["pluginId"] {
				t.Fatalf("凭据引用重建错误: %#v", ref)
			}
			delete(want, key)
		}
	}
	if len(want) != 0 {
		t.Fatalf("缺少旧模型凭据引用: %#v", want)
	}
}
