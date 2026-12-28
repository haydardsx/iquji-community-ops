package application

import (
	"context"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 兼容旧版随包处理器。外部声明不能用同名能力请求本地执行。
type pluginAdapter struct {
	execute        func(*Runtime, context.Context, domain.Task, PluginExecutionInput) (domain.Object, error)
	summary        func(domain.State, []domain.Object) domain.Object
	validateConfig func(domain.Object, []plugins.HostBinding, []string) error
}

var localAdapters map[string]pluginAdapter

func init() {
	localAdapters = map[string]pluginAdapter{
		"application-deployment": {execute: (*Runtime).executeDeploymentPlugin, summary: scopedDeploymentSummary},
		"host-monitoring":        {execute: (*Runtime).executeMonitoringPlugin, summary: scopedHealthSummary},
		"tunnel-server":          {execute: (*Runtime).executeFrpsPlugin, summary: scopedTunnelSummary},
		"gateway":                {execute: (*Runtime).executeGatewayAdapter},
		"certificate-http01":     {execute: (*Runtime).executeCertificateAdapter, validateConfig: validateCertificateAuthorityConfig},
	}
}

// 本地处理器只接受随包目录登记的能力，外部包使用公开协议。
func adapterCapability(m plugins.Manifest, local bool) string {
	if local {
		for _, capability := range m.Capabilities {
			if _, ok := localAdapters[capability]; ok && m.ID != "" && legacyCapabilityOwner[capability] == m.ID {
				return capability
			}
		}
		if len(m.Capabilities) == 0 && m.ID != "" {
			for capability := range localAdapters {
				if legacyCapabilityOwner[capability] == m.ID {
					return capability
				}
			}
		}
	}
	return ""
}

// 仅用于历史实例的诊断和占用保护，不能以此授予执行权限。
func legacyInstanceCapability(instance domain.Object) string {
	return adapterCapability(plugins.Manifest{ID: stringValue(instance["pluginId"])}, true)
}

func registeredAdapter(m plugins.Manifest, local bool) *pluginAdapter {
	if adapter, ok := localAdapters[adapterCapability(m, local)]; ok {
		return &adapter
	}
	return nil
}

func (r *Runtime) executeBuiltinPlugin(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	adapter := registeredAdapter(in.Manifest, true)
	if adapter == nil {
		return nil, errors.New("PLUGIN_BUILTIN_EXECUTOR_NOT_CONFIGURED")
	}
	return adapter.execute(r, ctx, task, in)
}
func (r *Runtime) executeCertificateAdapter(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	if task.Action == "invoke_plugin_action" {
		switch in.PluginAction {
		case "release":
			return r.releasePluginCertificate(ctx, in, stringValue(in.Arguments["certificateId"]))
		case "request":
			result, err := r.VerifyCertificate(ctx, stringValue(in.Arguments["certificateId"]))
			return domain.Object(result), err
		}
	}
	return r.executeAdapterContainer(ctx, in)
}
func (r *Runtime) executeAdapterContainer(ctx context.Context, in PluginExecutionInput) (domain.Object, error) {
	if r.BuiltinPluginExecutor == nil {
		return nil, errors.New("PLUGIN_BUILTIN_EXECUTOR_NOT_CONFIGURED")
	}
	return r.BuiltinPluginExecutor.Execute(ctx, in)
}
func (r *Runtime) executeGatewayAdapter(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	if stringValue(in.Config["driver"]) != "" && in.Config["driver"] != "traefik" {
		return nil, errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")
	}
	result, err := r.executeAdapterContainer(ctx, in)
	if err == nil && (task.Action == "install_plugin" || task.Action == "configure_plugin" && in.Config["driver"] == "traefik") {
		err = r.verifyInstalledPluginGateway(ctx, task)
	}
	return result, err
}
func grantedServers(instances []domain.Object) map[string]bool {
	ids := map[string]bool{}
	for _, instance := range instances {
		if instance["status"] == "running" {
			ids[stringValue(instance["serverId"])] = true
		}
	}
	return ids
}
func scopedHealthSummary(s domain.State, instances []domain.Object) domain.Object {
	allowed := grantedServers(instances)
	s.Servers = slices.DeleteFunc(slices.Clone(s.Servers), func(row domain.Object) bool { return !allowed[stringValue(row["id"])] })
	return healthHomeSummary(s)
}
func scopedTunnelSummary(s domain.State, instances []domain.Object) domain.Object {
	allowed := grantedServers(instances)
	s.FrpTunnels = slices.DeleteFunc(slices.Clone(s.FrpTunnels), func(row domain.FrpTunnel) bool { return !allowed[row.ServerID] })
	if len(s.FrpTunnels) == 0 {
		return instanceHomeSummary(s, stringValue(instances[0]["pluginId"]), instances)
	}
	return tunnelHomeSummary(s)
}
func scopedDeploymentSummary(s domain.State, instances []domain.Object) domain.Object {
	allowed := grantedServers(instances)
	included := map[string]bool{}
	s.Applications = slices.DeleteFunc(slices.Clone(s.Applications), func(row domain.Object) bool {
		id := stringValue(row["id"])
		cfg := findObjectBy(s.ApplicationDeploymentConfigs, "applicationId", id)
		manager := firstNonEmptyString(stringValue(deployedLocation(row)["deploymentManagerServerId"]), stringValue(cfg["deploymentManagerServerId"]))
		included[id] = allowed[manager]
		return !included[id]
	})
	s.OperationRuns = slices.DeleteFunc(slices.Clone(s.OperationRuns), func(run domain.OperationRun) bool { return !included[run.TargetID] })
	return deploymentHomeSummary(s)
}
