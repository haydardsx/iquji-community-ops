package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 资产与默认部署允许同名 ID；备份映射必须分开，避免改写运行资源身份。
func restoreApplicationAssets(state *domain.State, plan restoreObjectPlan) error {
	if !plan.selected[domain.BackupScopeProjects] {
		return nil
	}
	for _, incoming := range plan.assets {
		asset := domain.CloneObject(incoming)
		if existing := findObject(state.ApplicationAssets, stringValue(asset["id"])); existing != nil {
			for _, field := range []string{"name", "description", "tags"} {
				if value, ok := asset[field]; ok {
					existing[field] = value
				}
			}
			continue
		}
		state.ApplicationAssets = append(state.ApplicationAssets, asset)
	}
	for _, set := range plan.sets {
		if set.kind != "application" {
			continue
		}
		for _, imported := range set.items {
			deployment := findObject(state.Applications, stringValue(imported["id"]))
			if deployment == nil {
				return errors.New("DEPLOYMENT_RESTORE_INCOMPLETE")
			}
			parent := stringValue(imported["parentApplicationId"])
			if owner := plan.assetMap[parent]; owner != "" {
				deployment["parentApplicationId"] = owner
			}
		}
	}
	domain.MigrateApplicationAssets(state)
	return nil
}

func prepareRestoreApplicationAssets(current domain.State, plan *restoreObjectPlan, uploadID string) {
	if plan.assetMap != nil {
		return
	}
	plan.assetMap = map[string]string{}
	occupied := map[string]bool{}
	for _, asset := range current.ApplicationAssets {
		occupied[stringValue(asset["id"])] = true
	}
	key := scopedNaturalKey("projectId", "slug", "name")
	for _, asset := range plan.assets {
		original := stringValue(asset["id"])
		if project := plan.idMap[stringValue(asset["projectId"])]; project != "" {
			asset["projectId"] = project
		}
		existing := findObjectByNaturalKey(current.ApplicationAssets, key, key(asset))
		destination := original
		if existing != nil {
			destination = stringValue(existing["id"])
		} else if occupied[original] {
			destination = uniqueRestoredObjectID("application_asset", original, uploadID, occupied)
		}
		if existing != nil || occupied[original] {
			plan.conflicts = append(plan.conflicts, domain.RestoreConflict{ID: stableRestoreID("conflict", "application_asset", original, destination, key(asset)), Kind: "application_asset", SourceID: original, DestinationID: destination, NaturalKey: key(asset), ReasonCodes: []string{"APPLICATION_ASSET_CONFLICT"}, Summary: "目标中已存在相同应用资产"})
		}
		plan.assetMap[original], asset["id"] = destination, destination
		occupied[destination] = true
	}
}

func deploymentRestoreKey(item domain.Object) string {
	if stringValue(item["parentApplicationId"]) == "" {
		return scopedNaturalKey("projectId", "slug", "name")(item)
	}
	return compositeKey("projectId", "parentApplicationId", "deploymentName")(item)
}
