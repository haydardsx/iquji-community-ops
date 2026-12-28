package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 包管理只返回数量和准入结论，不返回主机、任务、业务对象或凭据标识。
type packageImpact struct {
	instances, runningInstances, dependents, activeTasks int
	catalogChange                                        bool
	choice                                               string
	references, environments                             map[string]bool
}

func (p *packageImpact) canDisable() bool {
	return p.choice == "" && p.runningInstances == 0 && p.activeTasks == 0 && p.dependents == 0
}

func (p *packageImpact) canRemove() bool {
	return (p.choice == "" || p.choice == "disabled") && p.instances == 0 && p.activeTasks == 0 && p.dependents == 0 && len(p.references) == 0
}

func (p *packageImpact) public() domain.Object {
	return domain.Object{
		"instances": p.instances, "runningInstances": p.runningInstances,
		"dependents": p.dependents, "activeTasks": p.activeTasks,
		"references": len(p.references), "environments": len(p.environments),
		"canDisable": p.canDisable(), "canRemove": p.canRemove(),
	}
}

// 一次遍历计算目录内所有版本的占用。同一任务可能既持有快照又包含多条模板步骤，只计一次。
func packageImpacts(s domain.State, catalog []domain.Object, skipTaskID string) map[string]*packageImpact {
	impacts := map[string]*packageImpact{}
	manifests := map[string]plugins.Manifest{}
	bundled, owners := map[string]string{}, map[string]string{}
	versions := map[string][]string{}
	for _, pkg := range catalog {
		id := stringValue(pkg["id"])
		pluginID := stringValue(objectMapFromAny(pkg["manifest"])["id"])
		impacts[id] = &packageImpact{choice: s.PluginChoices[packageChoiceKey(pkg)], references: map[string]bool{}, environments: map[string]bool{}}
		versions[pluginID] = append(versions[pluginID], id)
		if pkg["builtin"] == true {
			bundled[pluginID] = id
		}
		if manifest, err := pluginManifest(pkg); err == nil {
			manifests[id] = manifest
		}
	}
	for _, instance := range s.PluginInstances {
		id := firstNonEmptyString(bundled[stringValue(instance["pluginId"])], stringValue(instance["packageId"]))
		p := impacts[id]
		if p == nil {
			continue
		}
		if owner := stringValue(instance["id"]); owner != "" {
			owners[owner] = id
		}
		p.instances++
		if instance["status"] != "stopped" {
			p.runningInstances++
		}
		for _, field := range []string{"hostBindings", "retainedBindings"} {
			for _, ref := range instanceReferences(s, instance, pluginBindings(instance[field])) {
				p.references[deploymentDigest(ref)] = true
			}
		}
		for _, resource := range pluginEnvironmentBindingsForManifest(s, instance, manifests[id]) {
			p.environments[stringValue(resource["resourceId"])] = true
		}
		consumes := map[string]bool{}
		for _, dep := range manifests[id].Dependencies {
			key := dep.ID + "@" + dep.Version
			if target := impacts[key]; target != nil && target != p && !consumes[key] {
				target.dependents++
				consumes[key] = true
			}
		}
	}
	for _, ref := range s.AssetReferences {
		pluginID := stringValue(ref["pluginId"])
		id := owners[stringValue(ref["instanceId"])]
		if id != "" && manifests[id].ID == pluginID {
			impacts[id].references[deploymentDigest(ref)] = true
			continue
		}
		// 离线引用无法确定版本时，保守保护该插件的每个版本。
		for _, version := range versions[pluginID] {
			impacts[version].references[deploymentDigest(ref)] = true
		}
	}
	for _, task := range s.Tasks {
		if task.ID != "" && task.ID == skipTaskID || !domain.IsTaskActive(task.Status) {
			continue
		}
		used := map[string]bool{}
		if task.TargetKind == "plugin_package" && impacts[task.TargetID] != nil {
			impacts[task.TargetID].catalogChange = true
			used[task.TargetID] = true
		}
		capability := legacyTaskCapability[domain.TaskAction(task.Action)]
		used[bundled[legacyCapabilityOwner[capability]]] = true
		used[stringValue(task.Payload["expectedPackageId"])] = true
		steps := append([]domain.Object{task.Payload, objectMapFromAny(task.Payload["prepareFrps"])}, objectSlice(objectMapFromAny(task.Payload["plan"])["plugins"])...)
		for _, step := range steps {
			used[owners[stringValue(step["instanceId"])]] = true
			id := stringValue(objectMapFromAny(step["packageSnapshot"])["id"])
			if id == "" {
				continue
			}
			used[id] = true
			for _, dep := range manifests[id].Dependencies {
				used[dep.ID+"@"+dep.Version] = true
			}
		}
		for id := range used {
			if p := impacts[id]; p != nil {
				p.activeTasks++
			}
		}
	}
	return impacts
}
