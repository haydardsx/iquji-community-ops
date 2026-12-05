package plugins

import "testing"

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
