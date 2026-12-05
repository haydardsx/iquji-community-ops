package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestCertificateReleaseRequiresPermissionAndNoBusinessReferences(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	instance := domain.Object{"id": "plugin-cert", "pluginId": "iquops-cert", "serverId": "server-cert", "packageId": "iquops-cert@1.0.0", "status": "running", "permissions": []string{"certificate-release", "certificate-eab"}, "hostBindings": []plugins.HostBinding{{Name: "eab-kid", SecretRef: "removed-kid"}, {Name: "eab-hmac-key", SecretRef: "removed-key"}}}
	certificate := domain.Object{"id": "certificate-one", "signingPluginInstanceId": "plugin-cert"}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server-cert"}}
		state.PluginInstances = []domain.Object{instance}
		state.Certificates = []domain.Object{certificate}
		state.Domains = []domain.Object{{"id": "domain-one", "certificateId": certificate["id"]}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	input := PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-cert", PluginAction: "release", Arguments: domain.Object{"certificateId": certificate["id"]}}
	if _, err := runtime.RequestPluginOperation(ctx, "server-cert", input); err == nil || err.Error() != "CERTIFICATE_HAS_DOMAIN" {
		t.Fatal("业务仍引用时不得停止自动续期", err)
	}
	if err := store.MutateState(ctx, func(state *domain.State) error { state.Domains = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	task, err := runtime.RequestPluginOperation(ctx, "server-cert", input)
	if err != nil {
		t.Fatal(err)
	}
	if task.Status != "pending_confirmation" || !domain.TaskLocksConflict(task.QueueResources, []domain.TaskResourceLock{{Key: "certificate:certificate-one"}}) {
		t.Fatal("释放动作必须确认并持有资产锁")
	}
	state, _ := store.LoadState(ctx)
	m, err := pluginManifest(pluginPackage(state, "iquops-cert@1.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	in := PluginExecutionInput{Manifest: m, Instance: instance, Server: state.Servers[0], Action: input.Action, PluginAction: input.PluginAction, Permissions: objectStringSlice(instance["permissions"])}
	policy, err := runtime.pluginHostPolicy(ctx, state, in, pluginBindings(instance["hostBindings"]))
	if err != nil || len(policy.Secrets) != 0 {
		t.Fatal("已删除EAB秘密不得阻止释放负责人", err)
	}
	instance["permissions"] = []string{"certificate-eab"}
	if err = validatePluginAction(m, instance, input); err == nil || err.Error() != "PLUGIN_PERMISSION_DENIED" {
		t.Fatal("执行前撤销释放权限必须阻断", err)
	}
	certificate["signingPluginInstanceId"] = ""
	certificate["signingReleasedOwnerId"] = "plugin-cert"
	certificate["signingReleasedAt"] = "2026-01-01T00:00:00Z"
	state.Certificates = []domain.Object{certificate}
	instance["status"] = "stopped"
	if err = validateCertificatePluginAction(state, instance, input); err != nil {
		t.Fatal("释放成功后的重复请求必须幂等", err)
	}
}
