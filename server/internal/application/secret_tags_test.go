package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGenericSecretUseIgnoresTags(t *testing.T) {
	text := domain.Object{"assetType": "secret", "materialKind": "text", "tagIds": []string{"ssh"}}
	if secretMaterialCompatible(text, "ssh_key") || !secretMaterialCompatible(text, "git_token") || !secretMaterialCompatible(text, "registry_secret") {
		t.Fatal("标签改变了材料用途")
	}
	key := domain.Object{"assetType": "secret", "materialKind": "ssh_private_key"}
	if !secretMaterialCompatible(key, "ssh_key") || secretMaterialCompatible(key, "git_token") {
		t.Fatal("私钥格式未约束用途")
	}
}

func TestSecretTagDeleteKeepsMaterialBindings(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	asset := seedSecretAsset(t, ctx, r, domain.Object{"assetType": "secret", "name": "demo", "secretValue": "example-value", "tagIds": []string{"tag-git"}})
	task, err := r.RequestSecretTag(ctx, "delete_secret_tag", "tag-git", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = r.RunWorkerOnce(ctx); err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	saved := findObject(state.SecretAssets, stringValue(asset["id"]))
	if saved["secretRef"] != asset["secretRef"] || len(objectStringSlice(saved["tagIds"])) != 0 {
		t.Fatal("删除标签改变了密钥")
	}
	if value, err := r.Store.GetSecretMaterial(ctx, stringValue(asset["secretRef"])); err != nil || value != "example-value" {
		t.Fatal("材料丢失")
	}
}

func TestGenericSecretRotationKeepsFormatAndRevision(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	asset := seedSecretAsset(t, ctx, r, domain.Object{"assetType": "secret", "name": "文本", "secretValue": "first"})
	if _, err := r.RotateSecretAsset(ctx, stringValue(asset["id"]), domain.Object{"secretValue": validTestSSHPrivateKey}); err == nil || err.Error() != "SECRET_MATERIAL_KIND_INVALID" {
		t.Fatal("轮换改变了材料格式", err)
	}
	state := readState(t, ctx, r)
	if value, err := r.readApplicationMaterial(ctx, state, domain.Object{"secretRef": asset["secretRef"], "materialRevisionRef": asset["materialRef"]}); err != nil || value != "first" {
		t.Fatal("拒绝的轮换改变旧修订", err)
	}
}

func TestSecretTagRenameDoesNotRecreateDeletedTag(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	task, err := r.RequestSecretTag(ctx, "save_secret_tag", "tag-git", "代码")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Store.MutateState(ctx, func(state *domain.State) error {
		state.SecretTags = domain.DeleteObjectByID(state.SecretTags, "tag-git")
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.executeSecretTag(ctx, task); err == nil || err.Error() != "SECRET_TAG_NOT_FOUND" {
		t.Fatal("重命名复活了已删除标签", err)
	}
}
