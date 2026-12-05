package domain

import "testing"

func TestSecretTagsMigrationPreservesDeletionAndReferences(t *testing.T) {
	state := State{SecretAssets: []Object{{"id": "key", "assetType": "ssh_key", "secretRef": "material"}}}
	NormalizeSecretTags(&state)
	if len(state.SecretTags) != 4 || state.SecretAssets[0]["secretRef"] != "material" {
		t.Fatal("标签迁移改变了材料引用")
	}
	state.SecretTags = []Object{}
	state.SecretAssets[0]["tagIds"] = []string{}
	NormalizeSecretTags(&state)
	if len(state.SecretTags) != 0 || len(StringSliceFromAny(state.SecretAssets[0]["tagIds"])) != 0 {
		t.Fatal("已删除标签被重新添加")
	}
}
