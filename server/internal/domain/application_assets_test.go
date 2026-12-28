package domain

import "testing"

func TestApplicationAssetMigrationPreservesDeploymentIdentity(t *testing.T) {
	app := Object{"id": "app_original", "projectId": "project_one", "name": "示例", "deploymentGenerations": Object{"current": Object{"id": "release_one"}}}
	state := State{Applications: []Object{app}, ApplicationDeploymentConfigs: []Object{{"applicationId": "app_original", "serviceName": "existing-service"}}, Tasks: []Task{{TargetKind: "application", TargetID: "app_original"}}}
	MigrateApplicationAssets(&state)
	MigrateApplicationAssets(&state)
	if len(state.ApplicationAssets) != 1 || app["parentApplicationId"] != "app_original" || app["deploymentName"] != "default" || app["id"] != "app_original" || state.Tasks[0].TargetID != "app_original" || state.ApplicationDeploymentConfigs[0]["serviceName"] != "existing-service" {
		t.Fatal("迁移改变了运行身份或重复生成资产")
	}
	if state.ApplicationAssets[0]["deploymentGenerations"] != nil {
		t.Fatal("运行配置进入了应用资产")
	}
}

func TestMigrationPreviewConflictAndRollback(t *testing.T) {
	s := State{Applications: []Object{{"id": "dep", "projectId": "project", "name": "示例"}}, ApplicationInstances: []Object{{"id": "unit", "applicationId": "dep"}}}
	p := PreviewApplicationMigration(s)
	if len(p.Mappings) != 1 || len(p.Conflicts) != 0 || s.Applications[0]["parentApplicationId"] != nil {
		t.Fatal("预览写入或缺少映射")
	}
	for range 2 {
		if err := p.Apply(&s); err != nil || len(s.ApplicationAssets) != 1 {
			t.Fatal("重复迁移失败", err)
		}
	}
	if err := p.Rollback(&s); err != nil || len(s.ApplicationAssets) != 0 || s.Applications[0]["parentApplicationId"] != nil || s.ApplicationInstances[0]["id"] != "unit" {
		t.Fatal("回滚未还原历史身份", err)
	}
	s.ApplicationAssets = []Object{{"id": "dep", "projectId": "other"}}
	if err := p.Apply(&s); err == nil {
		t.Fatal("过期计划覆盖现有资料")
	}
	conflict := PreviewApplicationMigration(s)
	if len(conflict.Conflicts) != 1 || conflict.Apply(&s) == nil {
		t.Fatal("跨项目归属被静默覆盖")
	}
}

func TestMigrationRollbackProtectsPendingAndRetainedBindings(t *testing.T) {
	binding := Object{"assetKind": "application", "assetId": "app"}
	for _, tc := range []struct {
		name string
		bind func(*State)
	}{
		{"已登记", func(s *State) { s.AssetReferences = []Object{binding} }},
		{"旧绑定", func(s *State) { s.PluginInstances = []Object{{"hostBindings": []Object{binding}}} }},
		{"恢复后待授权", func(s *State) { s.PluginInstances = []Object{{"retainedBindings": []Object{binding}}} }},
		{"排队中的模板", func(s *State) {
			s.Tasks = []Task{{Status: "queued", Payload: Object{"plan": Object{"plugins": []Object{{"hostBindings": []Object{binding}}}}}}}
		}},
		{"待确认的资产操作", func(s *State) {
			s.Tasks = []Task{{Status: "pending_confirmation", TargetKind: "application_asset", TargetID: "app"}}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := State{Applications: []Object{{"id": "app", "projectId": "project"}}}
			plan := PreviewApplicationMigration(state)
			if err := plan.Apply(&state); err != nil {
				t.Fatal(err)
			}
			tc.bind(&state)
			if err := plan.Rollback(&state); err == nil || len(state.ApplicationAssets) != 1 {
				t.Fatal("回滚移除了仍被引用的应用")
			}
			state.AssetReferences, state.PluginInstances = nil, nil
			for i := range state.Tasks {
				state.Tasks[i].Status = "cancelled"
			}
			if err := plan.Rollback(&state); err != nil {
				t.Fatal("引用释放或任务取消后仍无法回滚", err)
			}
		})
	}
}
