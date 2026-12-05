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
