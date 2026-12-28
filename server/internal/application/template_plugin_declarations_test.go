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

func TestTemplateSeedsDeclareProvidersWithoutChangingSavedCatalog(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	s, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	s.Servers = append(s.Servers, readinessServer("builder", domain.Object{"ssh": true, "docker": true}))
	for _, template := range domain.DefaultApplicationTemplates() {
		t.Run(stringValue(template["id"]), func(t *testing.T) {
			if err := validateApplicationTemplate(template); err != nil {
				t.Fatal(err)
			}
			git := objectMapFromAny(objectMapFromAny(template["config"])["sourceConfig"])["provider"] == "git"
			input.Roles["build"] = "builder"
			steps, err := templatePluginSteps(s, template, input)
			if err != nil || len(steps) == 0 || steps[0]["role"] != "runtime" || steps[0]["pluginId"] != "iquops-deploy" || len(objectStringSlice(steps[0]["permissions"])) != 0 {
				t.Fatal("预置模板缺少明确部署依赖或扩大了授权", err)
			}
			if git {
				if len(steps) != 2 || !templateInstallsBuild(steps, "builder") {
					t.Fatal("Git 模板未显式声明构建插件")
				}
				input.Roles["build"] = "server_one"
				d := objectSlice(template["plugins"])
				for _, declarations := range [][]domain.Object{d, {d[1], d[0]}} {
					template["plugins"] = declarations
					steps, err = templatePluginSteps(s, template, input)
					if err != nil || len(steps) != 1 || steps[0]["role"] != "runtime" || !templateInstallsBuild(steps, "server_one") {
						t.Fatal("同机部署与构建角色依赖声明顺序", err)
					}
				}
			} else if len(steps) != 1 {
				t.Fatal("镜像模板不应引入构建插件")
			}
		})
	}
	reloaded, err := domain.NormalizeState([]byte(`{"applicationTemplateSeedVersion":2,"applicationTemplates":[{"id":"pmail","name":"自定义邮件"}]}`))
	if err != nil || len(reloaded.ApplicationTemplates) != 1 || reloaded.ApplicationTemplates[0]["plugins"] != nil {
		t.Fatal("已有模板被隐式追加依赖", err)
	}
}

func TestTemplateRejectsInvalidDeclarationsAndNestedBindings(t *testing.T) {
	for _, overrides := range []domain.Object{
		{"config": "value"},
		{"permissions": []any{"read", false}},
		{"permissions": []string{"read", "read"}},
		{"config": domain.Object{"lists": []any{[]any{domain.Object{"assetId": "local"}}}}},
	} {
		item := domain.Object{"pluginId": "example", "role": "runtime", "version": "1.0.0"}
		for key, val := range overrides {
			item[key] = val
		}
		if validateTemplatePlugins([]domain.Object{item}) == nil {
			t.Fatal("模板接受了无效声明", overrides)
		}
	}
}
