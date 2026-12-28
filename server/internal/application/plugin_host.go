package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/pluginhost"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"golang.org/x/crypto/ssh"
)

func pluginBindings(value any) []plugins.HostBinding {
	raw, _ := json.Marshal(value)
	var out []plugins.HostBinding
	_ = json.Unmarshal(raw, &out)
	return out
}
func validatePluginHostBindings(state domain.State, m plugins.Manifest, bindings []plugins.HostBinding, permissions []string) error {
	if err := m.ValidateBindings(bindings, permissions); err != nil {
		return err
	}
	for _, b := range bindings {
		if b.AssetID != "" && boundAsset(state, b.AssetKind, b.AssetID) == nil {
			return errors.New("PLUGIN_ASSET_NOT_FOUND")
		}
		if b.SecretRef == "" {
			continue
		}
		found := false
		for _, asset := range state.SecretAssets {
			if asset["secretRef"] == b.SecretRef {
				if found || stringValue(asset["pendingCreationOperationId"]) != "" {
					return errors.New("PLUGIN_SECRET_REFERENCE_INVALID")
				}
				found = true
			}
		}
		if !found {
			return errors.New("PLUGIN_SECRET_REFERENCE_INVALID")
		}
	}
	return nil
}
func (r *Runtime) pluginHostPolicy(ctx context.Context, state domain.State, in PluginExecutionInput, bindings []plugins.HostBinding) (pluginhost.Policy, error) {
	policy := pluginhost.Policy{InstanceID: stringValue(in.Instance["id"]), PluginID: in.Manifest.ID, Permissions: in.Permissions, Capabilities: in.Manifest.HostCapabilities, Bindings: bindings, Secrets: map[string]string{}, Resource: domain.Object{"instanceId": in.Instance["id"], "serverId": in.Server["id"], "pluginId": in.Manifest.ID, "version": in.Manifest.Version, "serviceName": pluginServiceName(in.Instance)}}
	if in.Action == "stop_plugin" || in.Action == "uninstall_plugin" || adapterCapability(in.Manifest, true) == "certificate-http01" && in.Action == "invoke_plugin_action" && in.PluginAction == "release" {
		// 撤销或卸载不依赖秘密仍然可用；缺失材料不能阻止收回实例能力。
		policy.Permissions = nil
		return policy, in.Manifest.ValidateBindings(bindings, in.Permissions)
	}
	if err := validatePluginHostBindings(state, in.Manifest, bindings, in.Permissions); err != nil {
		return policy, err
	}
	policy.Assets = map[string]map[string]any{}
	for _, b := range bindings {
		if b.AssetID != "" {
			policy.Assets[b.Name] = boundAsset(state, b.AssetKind, b.AssetID)
		}
		if b.SecretRef != "" {
			value, err := r.Store.GetSecretMaterial(ctx, b.SecretRef)
			if err != nil {
				return policy, errors.New("PLUGIN_SECRET_UNAVAILABLE")
			}
			if len(value) > 65536 {
				return policy, errors.New("PLUGIN_SECRET_TOO_LARGE")
			}
			policy.Secrets[b.SecretRef] = value
		}
	}
	return policy, nil
}
func (e *SystemPluginExecutor) preparePluginHost(ctx context.Context, client *ssh.Client, in PluginExecutionInput) error {
	root := pluginRemoteRoot(in.Instance)
	service := pluginServiceName(in.Instance) + "-host"
	exists, err := remotePluginServiceExists(ctx, client, service)
	if err != nil {
		return err
	}
	if exists {
		if err = assertPluginServiceOwnership(ctx, client, in, service); err != nil {
			return err
		}
	}
	// 宿主策略不挂载到第三方容器。socket 目录只读，插件无法替换入口。
	if err := remoteRun(ctx, client, "install -d -m 0700 "+shellQuote(root+"/host-policy")+" "+shellQuote(root+"/host-data")+"\ninstall -d -m 0755 "+shellQuote(root+"/host-rpc")); err != nil {
		return errors.New("PLUGIN_HOST_INSTALL_FAILED")
	}
	policy := in.HostPolicy
	if slices.Contains([]string{"stop_plugin", "uninstall_plugin"}, in.Action) {
		policy.Permissions = nil
		policy.Secrets = nil
		policy.Assets = nil
	}
	if err := writePluginHostPolicy(ctx, client, in, policy); err != nil {
		return err
	}
	if in.Action == "uninstall_plugin" {
		if exists {
			if err = remoteRun(ctx, client, "docker service rm "+shellQuote(service)); err != nil {
				return errors.New("PLUGIN_HOST_REMOVE_FAILED")
			}
		}
		return nil
	}
	if exists {
		return nil
	}
	status, err := readRemoteSwarmStatus(ctx, client, "")
	if err != nil || !status.ControlAvailable {
		return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
	}
	hostInput := in
	hostInput.Manifest.ID = "iquops-plugin-host"
	image, err := NewBuiltinPluginExecutor(e.Config).prepareBuiltinImage(ctx, client, hostInput)
	if err != nil {
		return err
	}
	args := []string{"docker", "service", "create", "--detach=true", "--name", service, "--replicas", "1", "--constraint", "node.id==" + status.NodeID, "--read-only", "--cap-drop", "ALL", "--cap-add", "CHOWN", "--mount", "type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock,readonly", "--mount", "type=bind,source=" + root + "/host-rpc,target=/run/iquops-host", "--mount", "type=bind,source=" + root + "/host-policy,target=/policy,readonly", "--mount", "type=bind,source=" + root + "/host-data,target=/data", "--label", "iquops.owner=iquops", "--label", "iquops.plugin-instance=" + stringValue(in.Instance["id"]), "--label", "iquops.plugin-id=" + in.Manifest.ID, image}
	if err = remoteRun(ctx, client, shellQuotedArguments(args)); err != nil {
		return errors.New("PLUGIN_HOST_INSTALL_FAILED")
	}
	return nil
}

func writePluginHostPolicy(ctx context.Context, client *ssh.Client, in PluginExecutionInput, policy pluginhost.Policy) error {
	root := pluginRemoteRoot(in.Instance)
	raw, err := json.Marshal(policy)
	if err != nil {
		return err
	}
	if err = writeRemoteFileBytes(ctx, client, root+"/host-policy/policy.pending", raw); err != nil {
		return errors.New("PLUGIN_HOST_POLICY_FAILED")
	}
	if err = remoteRun(ctx, client, "chmod 600 "+shellQuote(root+"/host-policy/policy.pending")+"\nmv -f "+shellQuote(root+"/host-policy/policy.pending")+" "+shellQuote(root+"/host-policy/policy.json")); err != nil {
		return errors.New("PLUGIN_HOST_POLICY_FAILED")
	}
	return nil
}

// 升级不得通过复用旧权限名或绑定名改变已批准的宿主能力。
func validatePluginUpgrade(state domain.State, instance domain.Object, next plugins.Manifest, bindings []plugins.HostBinding) error {
	old, err := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
	if err != nil {
		return err
	}
	for _, binding := range bindings {
		var before, after plugins.HostCapability
		for _, h := range old.HostCapabilities {
			if h.Name == binding.Name {
				before = h
			}
		}
		for _, h := range next.HostCapabilities {
			if h.Name == binding.Name {
				after = h
			}
		}
		if before.Name == "" || before.Kind != after.Kind || before.Permission != after.Permission || !bytes.Equal(before.Schema, after.Schema) {
			return errors.New("PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE")
		}
	}
	for _, dependent := range state.PluginInstances {
		if dependent["id"] == instance["id"] || dependent["serverId"] != instance["serverId"] {
			continue
		}
		manifest, err := pluginManifest(findObject(catalogPackages(state), stringValue(dependent["packageId"])))
		if err != nil {
			return err
		}
		for _, d := range manifest.Dependencies {
			if d.ID == next.ID && d.Version != next.Version {
				return errors.New("PLUGIN_DEPENDENT_VERSION_CONFLICT")
			}
		}
	}
	return nil
}
