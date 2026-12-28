package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func assetGuardCheck(t *testing.T, audit domain.Object, operation, kind, id string) domain.Object {
	t.Helper()
	for _, check := range objectSlice(audit["legacyGuardChecks"]) {
		if check["operation"] == operation && check["assetKind"] == kind && check["assetId"] == id {
			return check
		}
	}
	t.Fatalf("缺少保护审计 %s %s %s", operation, kind, id)
	return nil
}

func TestAuditAssetReferenceRebuildDoesNotReuseRegistrationAsLegacyProof(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "server-one"}}
	state.AssetReferences = []domain.Object{{
		"assetKind": "server", "assetId": "server-one", "pluginId": "example",
		"instanceId": "unavailable-instance", "objectId": "old-binding", "purpose": "retained", "policy": "block",
	}}
	before := deploymentDigest(state)
	audit := auditAssetReferenceRebuild(state)
	check := assetGuardCheck(t, audit, "delete", "server", "server-one")
	if check["registeredReferenceBlocked"] != true || check["legacyBlocked"] != false || check["rebuiltReferenceBlocked"] != false {
		t.Fatalf("统一登记污染了独立的旧保护结果: %#v", check)
	}
	if audit["equivalent"] != false || len(objectSlice(audit["staleReferences"])) != 1 || len(objectStringSlice(audit["legacyMissingTargets"])) != 1 {
		t.Fatalf("只有登记而无独立来源时不能报告等价: %#v", audit)
	}
	if before != deploymentDigest(state) || len(blockingReferences(state, "server", "server-one")) != 1 {
		t.Fatal("只读审计释放或修改了现有登记保护")
	}
}

func TestAuditAssetReferenceRebuildAcceptsMatchingIndependentBinding(t *testing.T) {
	state := domain.EmptyState()
	state.Projects = []domain.Object{{"id": "project-one"}}
	state.PluginInstances = []domain.Object{{
		"id": "instance-one", "pluginId": "example",
		"hostBindings": []domain.Object{{"name": "project", "assetKind": "project", "assetId": "project-one"}},
	}}
	state.AssetReferences = rebuildAssetReferences(state).SourceReferences
	audit := auditAssetReferenceRebuild(state)
	check := assetGuardCheck(t, audit, "delete", "project", "project-one")
	if audit["equivalent"] != true || check["decisionsMatch"] != true || check["legacyBlocked"] != true || audit["legacyGuardsRemovable"] != false {
		t.Fatalf("独立来源、登记和删除决策一致时应在声明范围内等价: %#v", audit)
	}
}

func TestAuditAssetReferenceRebuildComparesRealLegacyAssetGuards(t *testing.T) {
	for _, test := range []struct {
		name, kind, id, code string
		state                domain.State
		candidate            bool
	}{
		{
			name: "域名关联服务器", kind: "server", id: "server-one", code: "SERVER_REFERENCED_BY_DOMAIN",
			state: domain.State{Servers: []domain.Object{{"id": "server-one"}}, Domains: []domain.Object{{"id": "domain-one", "serverIds": []string{"server-one"}}}},
		},
		{
			name: "Jenkins入口网关", kind: "server", id: "gateway", code: "SERVER_REFERENCED_BY_ROUTE_GATEWAY",
			state: domain.State{Servers: []domain.Object{{"id": "gateway"}, {"id": "jenkins", "jenkinsAccess": domain.Object{"retiring": domain.Object{"gatewayServerId": "gateway", "domainId": "domain-one"}}}}},
		},
		{
			name: "插件安装位置", kind: "server", id: "server-one", code: "SERVER_HAS_PLUGIN_INSTANCE",
			state: domain.State{Servers: []domain.Object{{"id": "server-one"}}, PluginInstances: []domain.Object{{"id": "instance", "serverId": "server-one", "pluginId": "example", "status": "stopped"}}},
		},
		{
			name: "受管Docker环境", kind: "server", id: "server-one", code: "SERVER_HAS_MANAGED_DOCKER_RUNTIME",
			state: domain.State{Servers: []domain.Object{readinessServer("server-one", domain.Object{"docker": true})}},
		},
		{
			name: "域名跳转来源", kind: "domain", id: "source", code: "DOMAIN_REDIRECT_TARGET_IN_USE",
			state: domain.State{Domains: []domain.Object{{"id": "source", "redirect": domain.Object{"targetDomainId": "target"}}, {"id": "target"}}},
		},
		{
			name: "Jenkins生效域名", kind: "domain", id: "domain-one", code: "DOMAIN_ASSET_HAS_ACTIVE_ROUTE",
			state: domain.State{Domains: []domain.Object{{"id": "domain-one"}}, Servers: []domain.Object{{"id": "jenkins", "jenkinsAccess": domain.Object{"applied": domain.Object{"domainId": "domain-one"}}}}},
		},
		{
			name: "项目拥有应用资产", kind: "project", id: "project-one", code: "PROJECT_HAS_APPLICATIONS",
			state: domain.State{Projects: []domain.Object{{"id": "project-one"}}, ApplicationAssets: []domain.Object{{"id": "asset", "projectId": "project-one"}}},
		},
		{
			name: "应用活动任务", kind: "application", id: "asset", code: "APPLICATION_OPERATION_ACTIVE",
			state: domain.State{ApplicationAssets: []domain.Object{{"id": "asset"}}, Tasks: []domain.Task{{ID: "task", Action: "update_application", TargetKind: "application", TargetID: "asset", Status: "queued"}}},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			before := deploymentDigest(test.state)
			audit := auditAssetReferenceRebuild(test.state)
			check := assetGuardCheck(t, audit, "delete", test.kind, test.id)
			if check["legacyBlocked"] != true || check["rebuiltReferenceBlocked"] != test.candidate || !containsString(objectStringSlice(check["legacyCodes"]), test.code) {
				t.Fatalf("旧业务保护未独立核对: %#v", check)
			}
			if audit["equivalent"] != false || len(objectSlice(audit["legacyGuardMismatches"])) == 0 {
				t.Fatalf("缺少统一登记来源时不能报告等价: %#v", audit)
			}
			if test.kind == "application" {
				move := assetGuardCheck(t, audit, "move", test.kind, test.id)
				if move["legacyBlocked"] != true || move["rebuiltReferenceBlocked"] != false {
					t.Fatalf("应用迁移未保留活动任务保护: %#v", move)
				}
			}
			if before != deploymentDigest(test.state) {
				t.Fatal("保护审计修改了输入状态")
			}
		})
	}
}

func TestAuditAssetReferenceRebuildReportsOverbroadHistoricalSecretReference(t *testing.T) {
	state := domain.EmptyState()
	state.SecretAssets = []domain.Object{{"id": "secret-one", "secretRef": "secret-ref"}}
	state.ReleasePlans = []domain.Object{{
		"id": "finished-plan", "status": "succeeded",
		"buildSnapshot": domain.Object{"deliveryConfig": domain.Object{"registrySync": domain.Object{"enabled": true, "registrySecretRef": "secret-ref"}}},
	}}
	audit := auditAssetReferenceRebuild(state)
	check := assetGuardCheck(t, audit, "delete", "secret_asset", "secret-one")
	if check["legacyBlocked"] != false || check["rebuiltReferenceBlocked"] != true || check["decisionsMatch"] != false {
		t.Fatalf("终态历史被过度重建时必须报告反向差异: %#v", check)
	}
	if audit["equivalent"] != false {
		t.Fatal("重建范围过宽不能报告等价")
	}
}

func TestAuditAssetReferenceRebuildKeepsRuntimeLifecycleChecksSeparate(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "server-one"}, {"id": "server-empty"}}
	state.Applications = []domain.Object{{
		"id": "deployment", "deploymentGenerations": domain.Object{"previous": domain.Object{"services": []domain.Object{{"serverId": "server-one"}}}},
	}}
	state.FrpTunnelRuns = []domain.FrpTunnelRun{{ID: "run", ServerID: "server-one", Status: domain.FrpTunnelStatusRunning}}
	before := deploymentDigest(state)
	audit := auditAssetReferenceRebuild(state)
	checks := objectSlice(audit["legacyRuntimeGuardChecks"])
	if len(checks) != 4 || audit["legacyGuardsRemovable"] != false || audit["equivalenceScope"] != "asset-delete-and-move" {
		t.Fatalf("运行环境检查没有与资产引用等价范围分开: %#v", audit)
	}
	want := map[string]string{"swarm.uninstall": "SWARM_UNINSTALL_BLOCKED_DEPLOYMENT", "frps.uninstall": "FRPS_UNINSTALL_BLOCKED_ACTIVE_TUNNEL"}
	for _, check := range checks {
		if check["comparison"] != "legacy-only" || check["requiresLegacyGuard"] != true || check["rebuiltReferenceBlocked"] != nil {
			t.Fatalf("不能用通用资产引用冒充运行环境检查: %#v", check)
		}
		if check["assetId"] == "server-empty" {
			if check["legacyBlocked"] != false {
				t.Fatalf("无关服务器被错误阻断: %#v", check)
			}
			continue
		}
		operation := stringValue(check["operation"])
		if check["legacyBlocked"] != true || check["legacyCode"] != want[operation] {
			t.Fatalf("遗漏运行环境保护: %#v", check)
		}
		delete(want, operation)
	}
	if len(want) != 0 || before != deploymentDigest(state) {
		t.Fatal("运行环境审计遗漏操作或修改了输入状态")
	}
}
