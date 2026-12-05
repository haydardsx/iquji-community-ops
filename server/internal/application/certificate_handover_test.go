package application

import (
	"errors"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"strings"
	"testing"
)

func handoverState() domain.State {
	state := domain.EmptyState()
	config := domain.Object{"provider": "letsencrypt", "email": "ops@example.invalid", "termsAccepted": true}
	state.Servers = []domain.Object{{"id": "gateway-one", "tinyslbSocket": "/run/example.sock"}}
	state.CertificateAccounts = []domain.Object{{"id": "account-one", "config": config}}
	inline := cloneObject(config)
	inline["certificateAccountId"] = "account-one"
	state.PluginInstances = []domain.Object{{"id": "cert-plugin", "serverId": "gateway-one", "pluginId": "iquops-cert", "status": "running", "config": inline}}
	state.Ingresses = []domain.Object{{"id": "ingress-one", "serverIds": []string{"gateway-one"}}}
	state.Resolvers = []domain.Object{{"id": "resolver-one", "ingressId": "ingress-one"}}
	state.Certificates = []domain.Object{{"id": "certificate-one", "resolverId": "resolver-one", "domains": []string{"app.example.test"}, "challengeType": "http-01", "status": "valid"}}
	return state
}

func TestCertificateHandoverScopeRequiresWholeLocalGateway(t *testing.T) {
	state := handoverState()
	plan, err := certificateHandoverScope(state, "gateway-one", "cert-plugin")
	if err != nil || len(plan.certificates) != 1 {
		t.Fatal(plan, err)
	}
	state.Ingresses[0]["serverIds"] = []string{"gateway-one", "gateway-two"}
	if _, err = certificateHandoverScope(state, "gateway-one", "cert-plugin"); err == nil {
		t.Fatal("跨入口资产未阻断")
	}
	state = handoverState()
	state.Certificates[0]["signingOwnerId"] = "other-owner"
	if _, err = certificateHandoverScope(state, "gateway-one", "cert-plugin"); err == nil {
		t.Fatal("覆盖了现有签发负责人")
	}
	state = handoverState()
	delete(state.PluginInstances[0]["config"].(domain.Object), "certificateAccountId")
	if _, err = certificateHandoverScope(state, "gateway-one", "cert-plugin"); err == nil {
		t.Fatal("无保存账户仍能接管")
	}
}

func TestCertificateHandoverLocksAndGenericTaskBoundary(t *testing.T) {
	state := handoverState()
	task := domain.Task{Action: string(certificateHandoverAction), TargetKind: "server", TargetID: "gateway-one", Payload: domain.Object{"pluginInstanceId": "cert-plugin", "certificateIds": []string{"certificate-one"}}}
	locks := domain.TaskResources(state, task)
	for _, other := range []domain.Task{{TargetKind: "certificate", TargetID: "certificate-one"}, {TargetKind: "plugin_instance", TargetID: "cert-plugin"}, {TargetKind: "server", TargetID: "gateway-one"}} {
		if !domain.TaskLocksConflict(locks, domain.TaskResources(state, other)) {
			t.Fatal("接管未锁定被影响资源", other)
		}
	}

	state.Tasks = []domain.Task{task}
	state.Tasks[0].ID = "original-operation"
	state.Tasks[0].Status = "failed"
	state.Servers[0]["certificateHandoverRecoveryOperationId"] = "original-operation"
	if id, _ := domain.TaskExternalBlocker(state, domain.Task{ID: "other", TargetKind: "server", TargetID: "gateway-one"}); id != "original-operation" {
		t.Fatal("失败终态释放了未完成恢复资源")
	}

	runtime := &Runtime{}
	if _, err := runtime.CreateTask(t.Context(), string(certificateHandoverAction), "server", "gateway-one", "", task.Payload); err == nil || err.Error() != "CERTIFICATE_HANDOVER_PREFLIGHT_REQUIRED" {
		t.Fatal("通用入口绕过专用预检", err)
	}
	if !domain.IsDangerousAction(task.Action) {
		t.Fatal("接管没有确认边界")
	}
	if strings.Contains(certificateHandoverRemote, "service rm") || strings.Contains(certificateHandoverRemote, "service create") {
		t.Fatal("维护不应重建网关")
	}
}

func TestCertificateHandoverWorkerDiagnosticsRemainSpecific(t *testing.T) {
	for _, code := range []string{"CERTIFICATE_HANDOVER_WATCHDOG_START_FAILED", "CERTIFICATE_HANDOVER_GATEWAY_UPDATE_FAILED", "CERTIFICATE_HANDOVER_REVISION_CHANGED", "CERTIFICATE_HANDOVER_ROLLED_BACK", "CERTIFICATE_HANDOVER_ACCOUNT_INVALID"} {
		if actual := stableErrorCode(errors.New(code), "TASK_EXECUTION_FAILED"); actual != code {
			t.Fatal("接管原因被折叠", actual, code)
		}
	}
	if actual := stableErrorCode(errors.New("CERTIFICATE_HANDOVER_PRIVATE_KEY_SECRET"), "TASK_EXECUTION_FAILED"); actual != "TASK_EXECUTION_FAILED" {
		t.Fatal("任意远端正文被当作诊断", actual)
	}
}
