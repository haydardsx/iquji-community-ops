package plugins

import (
	"errors"
	"slices"
	"strings"
)

// EnvironmentRequirement 声明所需共享能力；具体宿主或集群绑定由安装目标解析。
// 版本区间只用于拒绝冲突，绝不授权插件升级已有宿主环境。
type EnvironmentRequirement struct {
	Capability     string `json:"capability"`
	MinimumVersion string `json:"minimumVersion,omitempty"`
	BeforeVersion  string `json:"beforeVersion,omitempty"`
}

func (m Manifest) ValidateEnvironment() error {
	seen := map[string]bool{}
	for _, requirement := range m.EnvironmentRequirements {
		if !slices.Contains([]string{"container.runtime", "container.orchestration"}, requirement.Capability) || seen[requirement.Capability] {
			return errors.New("PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID")
		}
		seen[requirement.Capability] = true
		for _, v := range []string{requirement.MinimumVersion, requirement.BeforeVersion} {
			if v != "" && !version.MatchString(v) {
				return errors.New("PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID")
			}
		}
		if requirement.MinimumVersion != "" && requirement.BeforeVersion != "" && compareEnvironmentVersion(requirement.MinimumVersion, requirement.BeforeVersion) >= 0 {
			return errors.New("PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID")
		}
	}
	return nil
}

func (requirement EnvironmentRequirement) AcceptsVersion(value string) bool {
	if requirement.MinimumVersion == "" && requirement.BeforeVersion == "" {
		return true
	}
	// Docker 发行包可能附带发行版后缀；比较明确的三段上游版本。
	value = strings.SplitN(strings.TrimPrefix(value, "v"), "-", 2)[0]
	if !version.MatchString(value) {
		return false
	}
	return (requirement.MinimumVersion == "" || compareEnvironmentVersion(value, requirement.MinimumVersion) >= 0) &&
		(requirement.BeforeVersion == "" || compareEnvironmentVersion(value, requirement.BeforeVersion) < 0)
}

func compareEnvironmentVersion(left, right string) int {
	l, r := strings.Split(left, "."), strings.Split(right, ".")
	for i := 0; i < 3; i++ {
		lv, rv := strings.TrimLeft(l[i], "0"), strings.TrimLeft(r[i], "0")
		if len(lv) < len(rv) {
			return -1
		}
		if len(lv) > len(rv) {
			return 1
		}
		if c := strings.Compare(lv, rv); c != 0 {
			return c
		}
	}
	return 0
}
