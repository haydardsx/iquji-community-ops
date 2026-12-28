package automation

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func (s *Service) pluginBusiness(ctx context.Context, c Client, call Call) (any, error) {
	a := call.Args
	target := a["target"]
	if call.Name == "plugin_asset_read" {
		return s.runtime.PluginAsset(ctx, target)
	}
	if call.Name == "plugin_packages" {
		if target != "plugins" {
			return nil, errors.New("AUTOMATION_TARGET_INVALID")
		}
		return s.runtime.PluginPackages(ctx)
	}
	if call.Name == "plugin_instances" {
		return s.runtime.PluginInstances(ctx, target)
	}
	raw, _ := json.Marshal(a)
	ctx = application.WithTaskRequest(ctx, "mcp-"+c.ID+"-"+tokenHash(a["requestKey"]), tokenHash(call.Name+string(raw)))
	var task domain.Task
	var err error
	switch call.Name {
	case "plugin_import":
		archive, decodeErr := base64.StdEncoding.DecodeString(a["packageBase64"])
		if decodeErr != nil {
			return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
		}
		pkg, readErr := plugins.ReadPackage(bytes.NewReader(archive))
		if readErr != nil {
			return nil, readErr
		}
		if target != pkg.Manifest.ID+"@"+pkg.Manifest.Version {
			return nil, errors.New("AUTOMATION_TARGET_INVALID")
		}
		task, err = s.runtime.ImportPluginPackage(ctx, bytes.NewReader(archive))
	case "plugin_enable_package":
		task, err = s.runtime.ChangePluginPackage(ctx, target, "enable")
	case "plugin_disable_package":
		task, err = s.runtime.ChangePluginPackage(ctx, target, "disable")
	case "plugin_remove_package":
		task, err = s.runtime.RemovePluginPackage(ctx, target)
	default:
		actions := map[string]string{"plugin_install": "install_plugin", "plugin_configure": "configure_plugin", "plugin_start": "start_plugin", "plugin_stop": "stop_plugin", "plugin_upgrade": "upgrade_plugin", "plugin_uninstall": "uninstall_plugin", "plugin_invoke": "invoke_plugin_action"}
		action := actions[call.Name]
		if action == "" {
			return nil, errors.New("AUTOMATION_COMMAND_UNKNOWN")
		}
		input := application.PluginOperationInput{Action: action, InstanceID: a["instance"], PackageID: a["package"], PluginAction: a["pluginAction"]}
		for _, field := range []struct {
			name string
			dest any
		}{{"config", &input.Config}, {"permissions", &input.Permissions}, {"arguments", &input.Arguments}, {"hostBindings", &input.HostBindings}} {
			if a[field.name] != "" && json.Unmarshal([]byte(a[field.name]), field.dest) != nil {
				return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
			}
		}
		if err = s.authorizeRelated(ctx, c, assetCalls(input.HostBindings)); err != nil {
			return nil, err
		}
		task, err = s.runtime.RequestPluginOperation(s.withPluginTargets(ctx, c), target, input)
	}
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}

func assetCalls(bindings []plugins.HostBinding) []Call {
	var calls []Call
	for _, b := range bindings {
		if b.AssetID != "" {
			calls = append(calls, Call{Name: "plugin_asset_read", Args: map[string]string{"target": b.AssetKind + ":" + b.AssetID}})
		}
	}
	return calls
}

func (s *Service) withPluginTargets(ctx context.Context, c Client) context.Context {
	return application.WithPluginTargetCheck(ctx, func(targets []string, invocationServer string) error {
		var related []Call
		for _, target := range targets {
			related = append(related, Call{Name: "plugin_asset_read", Args: map[string]string{"target": target}})
		}
		if invocationServer != "" {
			related = append(related, Call{Name: "plugin_invoke", Args: map[string]string{"target": invocationServer}})
		}
		return s.authorizeRelated(ctx, c, related)
	})
}
