package domain

// MigrateApplicationAssets 将原应用的基本资料拆为资产，保留部署身份和所有远端引用。
func MigrateApplicationAssets(state *State) {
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
