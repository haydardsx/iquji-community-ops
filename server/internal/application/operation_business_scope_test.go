package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestOperationBusinessScopeFollowsAssetsAndCertificateOwners(t *testing.T) {
	state := domain.State{
		Applications:      []domain.Object{{"id": "deployment", "parentApplicationId": "asset", "projectId": "project"}},
		ApplicationAssets: []domain.Object{{"id": "asset", "projectId": "project"}},
		Certificates:      []domain.Object{{"id": "certificate", "resolverId": "resolver", "signingPluginInstanceId": "signer"}},
		Resolvers:         []domain.Object{{"id": "resolver", "ingressId": "ingress"}},
		Ingresses:         []domain.Object{{"id": "ingress", "serverIds": []string{"gateway"}}},
		PluginInstances:   []domain.Object{{"id": "signer", "pluginId": "iquops-cert", "serverId": "gateway"}},
		Servers:           []domain.Object{{"id": "gateway"}, {"id": "unrelated"}},
		Tasks:             []domain.Task{{ID: "sign", Action: "invoke_plugin_action", TargetKind: "server", TargetID: "gateway", Payload: domain.Object{"instanceId": "signer", "arguments": domain.Object{"certificateId": "certificate"}}}},
	}
	deployment := operationScope(state, domain.OperationRun{Action: "restart_application", TargetKind: "application", TargetID: "deployment"})
	if deployment.ApplicationID != "deployment" || deployment.AssetApplicationID != "asset" || deployment.ProjectID != "project" || deployment.PluginID != "iquops-deploy" || !deployment.Reachable {
		t.Fatalf("应用资产与实际部署的日志归属混淆：%+v", deployment)
	}
	for _, query := range []TaskQuery{{AssetApplicationID: "asset"}, {ApplicationID: "deployment"}} {
		if !operationMatchesScope(deployment, query) {
			t.Fatal("资产/部署范围不能查询同一次运行")
		}
	}
	if operationMatchesScope(deployment, TaskQuery{AssetApplicationID: "other"}) {
		t.Fatal("资产范围越界")
	}
	for _, run := range []domain.OperationRun{
		{ID: "sign", Action: "invoke_plugin_action", TargetKind: "server", TargetID: "gateway"},
		{Action: "verify_certificate", TargetKind: "certificate", TargetID: "certificate"},
	} {
		scope := operationScope(state, run)
		if scope.CertificateID != "certificate" || scope.PluginID != "iquops-cert" || scope.Navigation != "plugins" || !scope.Reachable || !operationMatchesScope(scope, TaskQuery{CertificateID: "certificate", ServerID: "gateway"}) {
			t.Fatalf("签发任务未关联同一个证书及账户：%+v", scope)
		}
		if run.ID == "sign" && scope.InstanceID != "signer" || run.ID == "" && scope.InstanceID != "" {
			t.Fatal("旧签发历史不应根据当前证书反推账户")
		}
	}
	state.Certificates[0]["signingPluginInstanceId"] = "new-owner"
	if operationScope(state, domain.OperationRun{ID: "sign", Action: "invoke_plugin_action", TargetKind: "server", TargetID: "gateway"}).InstanceID != "signer" {
		t.Fatal("账户转移覆盖了原任务归属")
	}
	if scope := operationScope(state, domain.OperationRun{TargetKind: "resolver", TargetID: "resolver"}); scope.CertificateID != "" || scope.Reachable {
		t.Fatal("旧共享账户历史不能任意选取一个证书")
	}
	state.Certificates = nil
	if operationScope(state, domain.OperationRun{ID: "sign", Action: "invoke_plugin_action", TargetKind: "server", TargetID: "gateway"}).Reachable {
		t.Fatal("删除证书后不能点亮无对应业务的入口")
	}
}

func TestPluginHistoryRetainsOwnershipAfterUninstallWithoutMarkingOtherServers(t *testing.T) {
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	state := domain.State{
		PluginPackages: []domain.Object{pkg},
		Servers:        []domain.Object{{"id": "server"}, {"id": "other"}},
		Tasks:          []domain.Task{{ID: "uninstall", Action: "uninstall_plugin", TargetKind: "server", TargetID: "server", Payload: domain.Object{"instanceId": "removed", "packageSnapshot": pkg}, QueueResources: []domain.TaskResourceLock{{Key: "server:other"}}}},
	}
	run := domain.OperationRun{ID: "uninstall", Action: "uninstall_plugin", TargetKind: "server", TargetID: "server"}
	scope := operationScope(state, run)
	if scope.PluginID != "example-echo" || scope.InstanceID != "removed" || !scope.Reachable || len(scope.ServerIDs) != 1 || scope.ServerIDs[0] != "server" {
		t.Fatalf("卸载历史归属或维护范围错误：%+v", scope)
	}
	state.PluginPackages = nil
	if operationScope(state, run).Reachable {
		t.Fatal("插件包移除后不能指向不存在的工作区")
	}
}
