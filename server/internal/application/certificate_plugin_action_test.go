package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestCertificatePluginActionCannotChooseAnotherOwnerOrRawMaterial(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		gateway := domain.Object{"id": "gateway", "pluginId": "iquops-tinyslb", "serverId": "server-cert", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "config": domain.Object{"driver": "traefik"}, "health": domain.Object{"status": "healthy"}}
		state.Servers = []domain.Object{{"id": "server-cert", "tinyslbSocket": pluginRemoteRoot(gateway) + "/rpc/plugin.sock"}}
		state.PluginInstances = []domain.Object{{"id": "plugin-cert", "pluginId": "iquops-cert", "serverId": "server-cert", "packageId": "iquops-cert@1.0.0", "status": "running", "permissions": []string{"certificate-request"}}, gateway}
		state.Domains = []domain.Object{{"id": "domain", "name": "app.example.test", "serverIds": []string{"server-cert"}}}
		state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
		state.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"server-cert"}}}
		state.Certificates = []domain.Object{{"id": "cert-owned", "resolverId": "resolver", "domains": []string{"app.example.test"}, "signingPluginInstanceId": "plugin-cert"}, {"id": "cert-other", "domains": []string{"other.example.test"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	input := PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-cert", PluginAction: "request"}
	for _, tc := range []struct {
		arguments domain.Object
		code      string
	}{{domain.Object{"certificateId": "cert-other"}, "CERTIFICATE_PLUGIN_INSTANCE_MISMATCH"}, {domain.Object{"certificateId": "cert-owned", "domains": []string{"other.example.test"}}, "PLUGIN_INPUT_INVALID"}, {domain.Object{"certificateId": "cert-owned", "keyPEM": "untrusted"}, "PLUGIN_INPUT_INVALID"}} {
		input.Arguments = tc.arguments
		if _, err := runtime.RequestPluginOperation(ctx, "server-cert", input); err == nil || err.Error() != tc.code {
			t.Fatalf("越界输入未拒绝，得到 %v，预期 %s", err, tc.code)
		}
	}
	input.Arguments = domain.Object{"certificateId": "cert-owned"}
	task, err := runtime.RequestPluginOperation(ctx, "server-cert", input)
	if err != nil {
		t.Fatal(err)
	}
	if task.Status != "pending_confirmation" || !domain.TaskLocksConflict(task.QueueResources, []domain.TaskResourceLock{{Key: "certificate:cert-owned"}}) {
		t.Fatal("签发动作必须确认并锁定证书资产")
	}
	state, _ := store.LoadState(ctx)
	if err = certificateAssetOperationActive(state, "cert-owned"); err == nil {
		t.Fatal("待执行签发期间不得编辑或删除资产")
	}
	instance := state.PluginInstances[0]
	instance["permissions"] = []string{}
	m, _ := pluginManifest(pluginPackage(state, "iquops-cert@1.0.0"))
	if err = validatePluginAction(m, instance, input); err == nil || err.Error() != "PLUGIN_PERMISSION_DENIED" {
		t.Fatal("撤销签发权限后仍能执行", err)
	}
}

func TestManagedCertificateEntryCannotMoveWhileRemoteOwnerActive(t *testing.T) {
	state := domain.EmptyState()
	state.Certificates = []domain.Object{{"id": "cert-one", "resolverId": "resolver", "signingOwnerId": "plugin-cert"}}
	state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
	for _, tc := range []struct {
		collection string
		previous   domain.Object
		next       domain.Object
	}{{"resolvers", state.Resolvers[0], domain.Object{"id": "resolver", "ingressId": "another"}}, {"ingresses", domain.Object{"id": "ingress", "serverIds": []string{"server-one"}}, domain.Object{"id": "ingress", "serverIds": []string{"server-two"}}}} {
		if err := validateCertificateOwnerEntryChange(state, tc.collection, tc.previous, tc.next); err == nil || err.Error() != "CERTIFICATE_OWNER_MIGRATION_REQUIRED" {
			t.Fatal("远端续期负责人仍在运行时不能绕过证书修改网关", err)
		}
	}
}
