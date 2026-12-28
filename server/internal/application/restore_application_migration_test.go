package application

import (
	"bytes"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func legacyRestoreProjects() *domain.BackupProjectsData {
	return &domain.BackupProjectsData{
		Projects: []domain.Object{
			{"id": "project_one", "name": "示例项目一"},
			{"id": "project_two", "name": "示例项目二"},
		},
		Applications: []domain.Object{
			{"id": "dep_one", "name": "示例部署一", "parentApplicationId": "asset_shared", "projectId": "project_one"},
			{"id": "dep_two", "name": "示例部署二", "parentApplicationId": "asset_shared", "projectId": "project_two"},
		},
	}
}

func TestRestoreApplicationMigrationBlocksAmbiguousOwnership(t *testing.T) {
	for _, origin := range []string{"备份", "本地"} {
		t.Run(origin, func(t *testing.T) {
			r, store, ctx := newBackupRestoreRuntime(t)
			pkg := backupArchiveTestPackage(false, nil, nil)
			pkg.Manifest.ApplicationVersion = r.Version
			pkg.Manifest.SchemaVersion = domain.BackupSchemaVersion
			pkg.Payload.SchemaVersion = domain.BackupSchemaVersion
			legacy := legacyRestoreProjects()
			if origin == "备份" {
				pkg.Payload.Projects = legacy
			} else if err := store.MutateState(ctx, func(state *domain.State) error {
				state.Projects = append(state.Projects, legacy.Projects...)
				state.Applications = legacy.Applications
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			refreshBackupArchiveTestManifest(&pkg)
			var archive bytes.Buffer
			if err := WriteBackupArchive(&archive, pkg, "", nil); err != nil {
				t.Fatal(err)
			}
			upload, err := r.StageRestoreUpload(ctx, &archive, "")
			if err != nil {
				t.Fatal(err)
			}
			before, err := store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			session, err := r.restoreUploadSession(ctx, upload.UploadID)
			if err != nil {
				t.Fatal(err)
			}

			const code = "APPLICATION_MIGRATION_CONFLICT"
			for _, policy := range []domain.RestoreConflictPolicy{domain.RestoreConflictAbortOnConflict, domain.RestoreConflictOverwriteSelected} {
				options := domain.RestoreOptions{RequestedScopes: pkg.Manifest.RequestedScopes, ConflictPolicy: policy}
				preview, err := r.PreviewRestore(ctx, domain.RestorePreviewRequest{UploadID: upload.UploadID, Options: options})
				if err != nil || !slices.Equal(preview.Blockers, []string{code}) || len(preview.Conflicts) != 1 {
					t.Fatal("预览未拒绝歧义归属", err, preview.Blockers, preview.Conflicts)
				}
				conflict := preview.Conflicts[0]
				if conflict.Kind != "application_migration" || conflict.SourceID != "dep_two" || !strings.HasPrefix(conflict.Summary, origin) ||
					!strings.Contains(conflict.NaturalKey, "asset_shared") || !strings.Contains(conflict.NaturalKey, "project_two") || !slices.Equal(conflict.ReasonCodes, []string{code}) {
					t.Fatal("冲突信息缺少来源、应用或部署身份", conflict)
				}
				request := domain.RestoreExecuteRequest{UploadID: upload.UploadID, Options: options, PreviewDigest: preview.PreviewDigest}
				if _, err := r.CreateRestoreTask(ctx, request); err == nil || err.Error() != code {
					t.Fatal("存在冲突时仍可发起恢复", err)
				}
				if policy == domain.RestoreConflictOverwriteSelected {
					// 模拟升级前已经确认的覆盖任务。执行时必须从归档重新检查，不能依赖前端或入队拦截。
					payload, err := domain.EncodeObject(restoreTaskPayload{
						UploadID: upload.UploadID, Options: options, PreviewDigest: preview.PreviewDigest,
						StateDigest: preview.StateDigest, ArchiveSHA256: session.ArchiveSHA256,
					})
					if err != nil {
						t.Fatal(err)
					}
					task := domain.Task{Action: string(domain.TaskActionRestoreBackupOverwrite), TargetID: upload.UploadID, Payload: payload}
					if _, err = r.executeRestoreTask(ctx, task); err == nil || err.Error() != code {
						t.Fatal("执行阶段未重新拦截归属冲突", err)
					}
				}
			}
			after, err := store.LoadState(ctx)
			if err != nil || len(after.Tasks) != 0 || !reflect.DeepEqual(before.Projects, after.Projects) ||
				!reflect.DeepEqual(before.Applications, after.Applications) || !reflect.DeepEqual(before.ApplicationAssets, after.ApplicationAssets) {
				t.Fatal("被阻断的恢复改写了业务资料或创建任务", err)
			}
		})
	}
}

func TestRestoreApplicationMigrationRespectsEffectiveScopes(t *testing.T) {
	r, _, ctx := newBackupRestoreRuntime(t)
	scopes := []domain.BackupScope{domain.BackupScopeProjects, domain.BackupScopeServers}
	pkg := domain.BackupPackage{
		Manifest: domain.BackupManifest{EffectiveScopes: scopes},
		Payload: domain.BackupPayload{Scopes: scopes, Projects: legacyRestoreProjects(), Servers: &domain.BackupServersData{
			Servers: []domain.Object{{"id": "server_one", "name": "示例服务器", "publicHost": "192.0.2.8"}},
		}},
	}
	options := domain.RestoreOptions{RequestedScopes: []domain.BackupScope{domain.BackupScopeServers}, ConflictPolicy: domain.RestoreConflictOverwriteSelected}
	preview, err := r.previewRestorePackage(ctx, restoreUploadSession{}, pkg, options, "")
	if err != nil || len(preview.Blockers) != 0 || !slices.Equal(preview.SelectedScopes, options.RequestedScopes) {
		t.Fatal("无关应用冲突阻止了独立服务器恢复", err, preview.Blockers)
	}
	target := domain.EmptyState()
	target.Applications = legacyRestoreProjects().Applications
	plan := buildRestoreObjectPlan(target, pkg.Payload, preview.SelectedScopes, "upload", "")
	if err := applyRestoreObjectPlan(&target, plan, options.ConflictPolicy); err != nil ||
		findObject(target.Servers, "server_one") == nil || !reflect.DeepEqual(target.Applications, legacyRestoreProjects().Applications) {
		t.Fatal("独立服务器恢复失败或改写了无关应用", err)
	}
	pkg.Payload.Servers.AssetReferences = []domain.Object{{"assetKind": "application", "assetId": "asset_shared"}}
	preview, err = r.previewRestorePackage(ctx, restoreUploadSession{}, pkg, options, "")
	if err != nil || !slices.Contains(preview.Blockers, "APPLICATION_MIGRATION_CONFLICT") || !slices.Contains(preview.SelectedScopes, domain.BackupScopeProjects) {
		t.Fatal("由插件引用带入的项目恢复未校验归属", err, preview.Blockers)
	}
}

func TestRestoreApplicationMigrationRechecksOwnershipAtWrite(t *testing.T) {
	scopes := []domain.BackupScope{domain.BackupScopeProjects}
	target := domain.EmptyState()
	payload := domain.BackupPayload{Scopes: scopes, Projects: &domain.BackupProjectsData{
		Projects: []domain.Object{{"id": "incoming", "name": "待恢复项目"}},
	}}
	plan := buildRestoreObjectPlan(target, payload, scopes, "upload", "")
	if plan.outputError != nil {
		t.Fatal(plan.outputError)
	}
	target.Applications = legacyRestoreProjects().Applications
	err := applyRestoreObjectPlan(&target, plan, domain.RestoreConflictOverwriteSelected)
	if err == nil || err.Error() != "APPLICATION_MIGRATION_CONFLICT" || findObject(target.Projects, "incoming") != nil ||
		!reflect.DeepEqual(target.Applications, legacyRestoreProjects().Applications) {
		t.Fatal("预览后才发生的冲突未阻止写入", err)
	}
}

func TestRestoreApplicationMigrationPreservesLegacyIdentities(t *testing.T) {
	legacy := legacyRestoreProjects()
	legacy.Applications[1]["projectId"] = "project_one"
	legacy.Applications[0]["deploymentName"] = "预发布"
	legacy.Applications[1]["deploymentName"] = "生产"
	scopes := []domain.BackupScope{domain.BackupScopeProjects}
	payload := domain.BackupPayload{Projects: legacy, Scopes: scopes}
	target := domain.EmptyState()
	target.Applications = []domain.Object{{"id": "local", "name": "已有部署", "projectId": "local_project"}}
	plan := buildRestoreObjectPlan(target, payload, scopes, "upload", "")
	if target.Applications[0]["parentApplicationId"] != nil || legacy.Applications[0]["deploymentId"] != nil {
		t.Fatal("预览改写了原始数据")
	}
	if err := applyRestoreObjectPlan(&target, plan, domain.RestoreConflictAbortOnConflict); err != nil {
		t.Fatal(err)
	}
	if len(target.ApplicationAssets) != 2 || len(target.Applications) != 3 || findObject(target.ApplicationAssets, "asset_shared")["projectId"] != "project_one" {
		t.Fatal("旧归档未生成唯一应用或丢失原有资产")
	}
	for _, id := range []string{"dep_one", "dep_two"} {
		deployment := findObject(target.Applications, id)
		if deployment["parentApplicationId"] != "asset_shared" || deployment["deploymentId"] != id {
			t.Fatal("旧部署身份或归属未保留", id)
		}
	}
}
