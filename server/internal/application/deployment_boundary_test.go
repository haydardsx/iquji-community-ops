package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func inventoryFixture() (domain.State, domain.Object) {
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "host", "sshHostFingerprint": "trusted", "publicHost": "host.example"}}
	s.PluginInstances = []domain.Object{{"id": "runtime", "pluginId": "iquops-deploy", "serverId": "host", "status": "running", "packageId": "iquops-deploy@1.0.0", "permissions": []string{"deployment-adopt"}}}
	report := discoveredFixture()
	report["id"] = "host"
	report["gatewayInstances"] = []domain.Object{{"id": "gateway"}}
	second := cloneObject(objectSlice(report["applications"])[0])
	second["applicationId"] = "second"
	report["applications"] = append(objectSlice(report["applications"]), second)
	return s, report
}

func TestInventoryPreviewDoesNotAdopt(t *testing.T) {
	s, report := inventoryFixture()
	before := deploymentDigest(s)
	previewDeploymentInventory(s, s.Servers[0], report)
	if before != deploymentDigest(s) || objectSlice(report["applications"])[0]["importState"] != "create" {
		t.Fatal("只读盘点改变了本机业务或未展示新增项")
	}
	s.DeploymentDiscoveries = []domain.Object{report}
	p := domain.Object{"runtimeKind": "swarm", "applicationId": "app_a", "projectId": "project_a", "projectName": "业务", "applicationName": "网站", "revision": "rev1", "previewId": report["previewId"]}
	if _, err := validateAdoption(s, "host", p); err != nil {
		t.Fatal(err)
	}
	if err := commitAdoption(&s, "host", p, report); err != nil {
		t.Fatal(err)
	}
	if len(s.Applications) != 1 || s.Applications[0]["id"] != "app_a" || len(s.GatewayRoutes)+len(s.Domains)+len(s.Certificates) != 0 || len(s.PluginInstances) != 1 {
		t.Fatal("跨应用或插件接管")
	}
	if err := commitAdoption(&s, "host", p, report); err == nil {
		t.Fatal("重复接管")
	}
}
func TestAdoptionRejectsStaleScope(t *testing.T) {
	for _, reason := range []string{"permissions", "status", "disabled", "removed", "bindings", "reapproval", "host", "version", "asset", "owner", "name", "preview", "failed"} {
		t.Run(reason, func(t *testing.T) {
			s, report := inventoryFixture()
			previewDeploymentInventory(s, s.Servers[0], report)
			s.DeploymentDiscoveries = []domain.Object{report}
			fresh := domain.CloneObjectWithoutUserReferences(report)
			p := domain.Object{"runtimeKind": "swarm", "applicationId": "app_a", "projectId": "project_a", "projectName": "业务", "applicationName": "网站", "revision": "rev1", "previewId": report["previewId"]}
			switch reason {
			case "permissions":
				s.PluginInstances[0]["permissions"] = []string{}
			case "status":
				s.PluginInstances[0]["status"] = "stopped"
			case "disabled", "removed":
				s.PluginChoices = map[string]string{"iquops-deploy": reason}
				if _, err := inventoryInstance(s, "host", false); err == nil {
					t.Fatal("插件停用或卸载后仍能盘点")
				}
			case "bindings":
				s.PluginInstances[0]["hostBindings"] = []domain.Object{{"assetId": "changed"}}
			case "reapproval":
				s.PluginInstances[0]["requiresReauthorization"] = true
			case "host":
				s.Servers[0]["publicHost"] = "changed.example"
			case "version":
				objectSlice(fresh["applications"])[0]["revision"] = "rev2"
			case "asset":
				s.ApplicationAssets = []domain.Object{{"id": "app_a", "projectId": "other"}}
			case "owner":
				objectSlice(fresh["applications"])[0]["parentApplicationId"] = "other"
			case "name":
				s.Applications = []domain.Object{{"id": "other", "parentApplicationId": "app_a", "deploymentName": "default"}}
			case "preview":
				p["previewId"] = "stale"
			case "failed":
				report["status"] = "unavailable"
			}
			before := deploymentDigest(s)
			if err := commitAdoption(&s, "host", p, fresh); err == nil || before != deploymentDigest(s) {
				t.Fatal("目标变化后仍然写入")
			}
		})
	}
}

func TestLegacyClaimRequiresSelectedServiceAndVersion(t *testing.T) {
	before := domain.Object{"services": []domain.Object{{"serviceId": "a", "version": 4}, {"serviceId": "b", "version": 6}}}
	after := domain.Object{"revision": "expected", "claimedServiceVersions": domain.Object{"a": 4, "b": 6}, "services": []domain.Object{{"serviceId": "a", "version": 7}, {"serviceId": "b", "version": 6}}}
	if !verifiedClaim(before, after, "expected") || verifiedClaim(before, after, "different") {
		t.Fatal("没有校验回读清单")
	}
	objectSlice(after["services"])[1]["version"] = 8
	if verifiedClaim(before, after, "expected") {
		t.Fatal("非选中服务发生变化")
	}
}

func TestLegacyPreviewDisclosesMissingBindingsAndPinsSelectedProject(t *testing.T) {
	s, report := inventoryFixture()
	service := domain.Object{"serviceId": "svc", "serviceName": "web", "slotKey": "main", "version": 4, "serverId": "other_node"}
	item := domain.Object{"runtimeKind": "swarm", "applicationId": "legacy", "revision": "v1", "services": []domain.Object{service}}
	report["applications"] = []domain.Object{item}
	s.Projects = append(s.Projects, domain.Object{"id": "example", "name": "示例项目"})
	previewDeploymentInventory(s, s.Servers[0], report)
	if item["importState"] != "legacy" || len(objectStringSlice(item["missingBindings"])) != 2 || !containsString(objectStringSlice(item["missingNodes"]), "other_node") {
		t.Fatal("旧服务缺失的绑定或节点未显示")
	}
	s.DeploymentDiscoveries = []domain.Object{report}
	input := AdoptDeploymentInput{PreviewID: stringValue(report["previewId"]), ApplicationID: "legacy", ProjectID: "example", ProjectName: "示例项目", ApplicationName: "网站", Revision: "v1"}
	task, err := prepareDeploymentAdoption(t.Context(), s, "host", input)
	if err != nil {
		t.Fatal(err)
	}
	s.Projects = domain.DeleteObjectByID(s.Projects, "example")
	if _, err = validateAdoption(s, "host", task.Payload); err == nil {
		t.Fatal("确认期间删除的旧项目会被接管重新创建")
	}
	service["version"] = 0
	previewDeploymentInventory(s, s.Servers[0], report)
	if item["importState"] != "conflict" {
		t.Fatal("无服务版本仍可接管")
	}
}
