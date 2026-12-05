package domain

// NormalizeSecretTags 只初始化一次标签；用户删除默认标签后不会在下次启动补回。
func NormalizeSecretTags(state *State) {
	if state.SecretTags == nil {
		state.SecretTags = []Object{}
	}
	for _, asset := range state.SecretAssets {
		if asset["materialKind"] == nil {
			if asset["assetType"] == "ssh_key" {
				asset["materialKind"] = "ssh_private_key"
			} else {
				asset["materialKind"] = "text"
			}
		}
	}
	if state.SecretTagsVersion > 0 {
		return
	}
	defaults := []struct{ id, name, kind string }{{"tag-ssh", "SSH", "ssh_key"}, {"tag-git", "Git", "git_token"}, {"tag-registry", "Registry", "registry_secret"}, {"tag-application", "Application", "application_secret"}}
	for _, item := range defaults {
		state.SecretTags = append(state.SecretTags, Object{"id": item.id, "name": item.name, "createdAt": Now(), "updatedAt": Now()})
		for _, asset := range state.SecretAssets {
			if asset["assetType"] == item.kind && asset["tagIds"] == nil {
				asset["tagIds"] = []string{item.id}
			}
		}
	}
	state.SecretTagsVersion = 1
}
