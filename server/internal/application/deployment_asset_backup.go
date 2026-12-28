package application

import (
	"errors"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

var errRestoreApplicationMigration = errors.New("APPLICATION_MIGRATION_CONFLICT")

// 先分别检查归档和本地的原始归属，避免重写标识后将身份冲突误判为可覆盖的同名项。
func (plan *restoreObjectPlan) checkApplicationMigration(current *domain.State, projects *domain.BackupProjectsData) error {
	report := func(origin string, conflicts []domain.Object) {
		for i, conflict := range conflicts {
			asset := stringValue(conflict["assetId"])
			deployment := stringValue(conflict["deploymentId"])
			project := stringValue(conflict["projectId"])
			key := "应用 " + firstNonEmptyString(asset, "（缺少标识）")
			if _, ok := conflict["deploymentId"]; ok {
				key = strings.Join([]string{
					key,
					"部署 " + firstNonEmptyString(deployment, "（缺少标识）"),
					"项目 " + firstNonEmptyString(project, "（缺少标识）"),
				}, " · ")
			}
			plan.conflicts = append(plan.conflicts, domain.RestoreConflict{
				ID:          stableRestoreID("conflict", "application_migration", origin, asset, deployment, project, strconv.Itoa(i)),
				Kind:        "application_migration",
				SourceID:    firstNonEmptyString(deployment, asset),
				NaturalKey:  key,
				ReasonCodes: []string{errRestoreApplicationMigration.Error()},
				Summary:     origin + "的应用标识或部署归属冲突，须先核对原记录",
			})
		}
	}
	local := domain.PreviewApplicationMigration(*current)
	report("本地", local.Conflicts)
	if projects != nil {
		archive := domain.State{ApplicationAssets: projects.ApplicationAssets, Applications: projects.Applications}
		report("备份", domain.PreviewApplicationMigration(archive).Conflicts)
	}
	if len(plan.conflicts) > 0 {
		return errRestoreApplicationMigration
	}
	return local.Apply(current)
}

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
	return domain.PreviewApplicationMigration(*state).Apply(state)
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
