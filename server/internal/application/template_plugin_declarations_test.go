package application

import (
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestTemplateDependencyUsesExplicitDeclarationBeforeTraversal(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	dependency := pluginTestPackage("1.0.0", []string{"echo"})
	manifest, _ := pluginManifest(dependency)
	manifest.ConfigSchema = json.RawMessage(`{"type":"object","required":["message"],"properties":{"message":{"type":"string"}},"additionalProperties":false}`)
	dependency["manifest"] = pluginObject(manifest)
	parent := pluginTestPackage("1.0.0", []string{"echo"})
	manifest, _ = pluginManifest(parent)
	manifest.ID = "example-dependent"
	manifest.Actions[0].ControlID = "plugin.example-dependent.echo"
	manifest.Dependencies = []plugins.Dependency{{ID: "example-echo", Version: "1.0.0"}}
	parent["id"], parent["manifest"] = "example-dependent@1.0.0", pluginObject(manifest)
	state.PluginPackages = append(state.PluginPackages, parent, dependency)
	parentDeclaration := domain.Object{"pluginId": "example-dependent", "version": "1.0.0", "role": "runtime"}
	childDeclaration := domain.Object{"pluginId": "example-echo", "version": "1.0.0", "role": "runtime", "config": domain.Object{"message": "approved"}, "permissions": []string{"echo"}}
	for _, declarations := range [][]domain.Object{{parentDeclaration, childDeclaration}, {childDeclaration, parentDeclaration}} {
		template := domain.Object{"config": domain.Object{}, "plugins": declarations}
		steps, err := templatePluginSteps(state, template, input)
		if err != nil {
			t.Fatal("显式配置未被依赖读取", err)
		}
		var found bool
		for _, step := range steps {
			if step["pluginId"] == "example-echo" {
				found = true
				if objectMapFromAny(step["config"])["message"] != "approved" || len(objectStringSlice(step["permissions"])) != 1 {
					t.Fatal("依赖丢失配置或权限", step)
				}
			}
		}
		if !found {
			t.Fatal("未计划依赖")
		}
	}
	input.Roles["gateway"] = "server_one"
	conflicting := cloneObject(childDeclaration)
	conflicting["role"], conflicting["config"] = "gateway", domain.Object{"message": "conflict"}
	if _, _, err := templatePluginDeclarations(domain.Object{"plugins": []domain.Object{childDeclaration, conflicting}}, input); err == nil || err.Error() != "APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT" {
		t.Fatal("同节点冲突配置未拒绝", err)
	}
}
