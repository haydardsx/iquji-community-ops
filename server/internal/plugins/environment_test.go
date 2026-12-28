package plugins

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestEnvironmentVersionBoundsRejectConflictWithoutInstallationPolicy(t *testing.T) {
	requirement := EnvironmentRequirement{Capability: "container.runtime", MinimumVersion: "27.5.0", BeforeVersion: "29.0.0"}
	for _, test := range []struct {
		version string
		ok      bool
	}{{"27.4.99", false}, {"27.5.0", true}, {"28.1.0-ce", true}, {"29.0.0", false}, {"installed", false}} {
		if requirement.AcceptsVersion(test.version) != test.ok {
			t.Fatal(test)
		}
	}
	manifest := Manifest{EnvironmentRequirements: []EnvironmentRequirement{{Capability: "container.runtime", MinimumVersion: "29.0.0", BeforeVersion: "28.0.0"}}}
	if manifest.ValidateEnvironment() == nil {
		t.Fatal("空版本区间被接受")
	}
	manifest.EnvironmentRequirements = []EnvironmentRequirement{{Capability: "docker-socket"}}
	if manifest.ValidateEnvironment() == nil {
		t.Fatal("通用Docker访问被当作共享环境能力")
	}
}

func TestExternalPackageRequiresDeclaredContainerAndOrchestration(t *testing.T) {
	for _, requirements := range [][]EnvironmentRequirement{
		{{Capability: "container.runtime"}, {Capability: "container.orchestration"}},
		{{Capability: "container.runtime", MinimumVersion: "27.5.0"}, {Capability: "container.orchestration"}},
		{{Capability: "container.runtime"}, {Capability: "container.orchestration", BeforeVersion: "29.0.0"}},
	} {
		manifest := testManifest()
		manifest.EnvironmentRequirements = requirements
		raw, err := json.Marshal(manifest)
		if err != nil {
			t.Fatal(err)
		}
		decoded, err := DecodeManifest(raw, false)
		if err != nil || len(decoded.EnvironmentRequirements) != 2 {
			t.Fatal("有效的容器与编排环境声明未被保留", err)
		}
		for _, expected := range requirements {
			if !slices.Contains(decoded.EnvironmentRequirements, expected) {
				t.Fatal("已声明的版本约束被覆盖")
			}
		}
	}
	for _, requirements := range [][]EnvironmentRequirement{
		nil,
		{},
		{{Capability: "container.runtime"}},
		{{Capability: "container.orchestration"}},
	} {
		manifest := testManifest()
		manifest.EnvironmentRequirements = requirements
		raw, err := json.Marshal(manifest)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = DecodeManifest(raw, false); err == nil {
			t.Fatal("外部插件未明确声明完整运行前置却被接受", requirements)
		}
		if err = manifest.Validate(false); err == nil {
			t.Fatal("未完整声明运行前置的外部 Manifest 可直接通过校验", requirements)
		}
	}
}

func TestTemplateActionNeedsDeploymentAndAssetCapability(t *testing.T) {
	m := testManifest()
	m.TemplateAction = "echo"
	if m.Validate(false) == nil {
		t.Fatal("未声明提供者能力")
	}
	m.Capabilities = []string{"application-deployment"}
	if m.Validate(false) == nil {
		t.Fatal("缺少绑定的资产访问能力")
	}
	m.HostCapabilities = []HostCapability{{Name: "origin", Kind: "asset-read", Permission: "echo"}}
	m.Actions[0].ReadOnly = true
	if m.Validate(false) == nil {
		t.Fatal("只读动作不可登记为模板执行动作")
	}
}
