package domain

import (
	"errors"
	"reflect"
	"slices"
)

// 迁移计划只保留拆分前后的应用资料以及身份映射，不改写发布、实例或任务。
type ApplicationMigration struct {
	Mappings                                                       []Object
	Conflicts                                                      []Object
	beforeAssets, beforeDeployments, afterAssets, afterDeployments []Object
}

func PreviewApplicationMigration(state State) ApplicationMigration {
	p := ApplicationMigration{beforeAssets: CloneObjectSlice(state.ApplicationAssets), beforeDeployments: CloneObjectSlice(state.Applications)}
	state.ApplicationAssets = CloneObjectSlice(state.ApplicationAssets)
	state.Applications = CloneObjectSlice(state.Applications)
	p.Mappings, p.Conflicts = applicationIdentities(state)
	if len(p.Conflicts) == 0 {
		migrateIdentifiedApplications(&state)
	}
	p.afterAssets, p.afterDeployments = state.ApplicationAssets, state.Applications
	return p
}
func (p ApplicationMigration) Apply(s *State) error    { return p.change(s, false) }
func (p ApplicationMigration) Rollback(s *State) error { return p.change(s, true) }
func (p ApplicationMigration) change(s *State, reverse bool) error {
	if len(p.Conflicts) > 0 {
		return errors.New("APPLICATION_MIGRATION_CONFLICT")
	}
	a, d, b, e := p.beforeAssets, p.beforeDeployments, p.afterAssets, p.afterDeployments
	if reverse {
		a, d, b, e = b, e, a, d
	}
	same := func(assets, deployments []Object) bool {
		return reflect.DeepEqual(CloneObjectSlice(s.ApplicationAssets), assets) && reflect.DeepEqual(CloneObjectSlice(s.Applications), deployments)
	}
	if same(b, e) {
		return nil
	}
	if !same(a, d) {
		return errors.New("APPLICATION_MIGRATION_CHANGED")
	}
	if reverse {
		for _, ref := range applicationMigrationReferences(*s) {
			if ref["assetKind"] == "application" && FindObject(a, StringValue(ref["assetId"])) != nil && FindObject(b, StringValue(ref["assetId"])) == nil {
				return errors.New("APPLICATION_MIGRATION_CHANGED")
			}
		}
	}
	s.ApplicationAssets, s.Applications = CloneObjectSlice(b), CloneObjectSlice(e)
	return nil
}

func applicationIdentities(s State) ([]Object, []Object) {
	var mappings, conflicts []Object
	assets, seen := map[string]string{}, map[string]bool{}
	instances := map[string][]string{}
	for _, instance := range s.ApplicationInstances {
		id := StringValue(instance["applicationId"])
		instances[id] = append(instances[id], StringValue(instance["id"]))
	}
	for _, asset := range s.ApplicationAssets {
		owner := StringValue(asset["id"])
		if _, exists := assets[owner]; exists || owner == "" {
			conflicts = append(conflicts, Object{"assetId": owner, "reason": "APPLICATION_ASSET_CONFLICT"})
		}
		assets[owner] = StringValue(asset["projectId"])
	}
	for _, item := range s.Applications {
		id, owner, project := StringValue(item["id"]), StringValue(item["parentApplicationId"]), StringValue(item["projectId"])
		if owner == "" {
			owner = id
		}
		mapping := Object{"deploymentId": id, "assetId": owner, "projectId": project, "instanceIds": slices.Clone(instances[id])}
		if original, exists := assets[owner]; id == "" || seen[id] || exists && original != "" && project != "" && original != project {
			conflicts = append(conflicts, mapping)
		} else {
			mappings = append(mappings, mapping)
		}
		if assets[owner] == "" {
			assets[owner] = project
		}
		seen[id] = true
	}
	return mappings, conflicts
}

// MigrateApplicationAssets 将原应用的基本资料拆为资产，保留部署身份和所有远端引用。
func MigrateApplicationAssets(state *State) {
	if _, conflicts := applicationIdentities(*state); len(conflicts) > 0 {
		return
	}
	migrateIdentifiedApplications(state)
}

func migrateIdentifiedApplications(state *State) {
	if state.ApplicationAssets == nil {
		state.ApplicationAssets = []Object{}
	}
	assets := map[string]bool{}
	for _, asset := range state.ApplicationAssets {
		assets[StringValue(asset["id"])] = true
	}
	for _, deployment := range state.Applications {
		id := StringValue(deployment["id"])
		owner := StringValue(deployment["parentApplicationId"])
		if owner == "" {
			owner = id
			deployment["parentApplicationId"] = owner
		}
		if !assets[owner] {
			asset := Object{"id": owner}
			for _, key := range []string{"name", "description", "projectId", "slug", "tags", "createdAt", "updatedAt"} {
				if value, exists := deployment[key]; exists {
					asset[key] = value
				}
			}
			state.ApplicationAssets = append(state.ApplicationAssets, asset)
			assets[owner] = true
		}
		if StringValue(deployment["deploymentName"]) == "" {
			deployment["deploymentName"] = "default"
		}
		deployment["deploymentId"] = id
	}
}

// 历史实例可能只有绑定、尚无独立登记。恢复保留的绑定与未完成任务同样阻止回滚移除资产。
func applicationMigrationReferences(s State) []Object {
	refs := slices.Clone(s.AssetReferences)
	for _, instance := range s.PluginInstances {
		refs = append(refs, ObjectSliceFromAny(instance["hostBindings"])...)
		refs = append(refs, ObjectSliceFromAny(instance["retainedBindings"])...)
	}
	for _, task := range s.Tasks {
		if !IsTaskActive(task.Status) {
			continue
		}
		if task.TargetKind == "application_asset" {
			refs = append(refs, Object{"assetKind": "application", "assetId": task.TargetID})
		}
		refs = append(refs, ObjectSliceFromAny(task.Payload["hostBindings"])...)
		for _, step := range ObjectSliceFromAny(ObjectFromAny(task.Payload["plan"])["plugins"]) {
			refs = append(refs, ObjectSliceFromAny(step["hostBindings"])...)
		}
	}
	return refs
}
