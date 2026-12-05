package sqlite

import (
	"context"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"path/filepath"
	"testing"
)

func TestGenericSecretMigrationPreservesIdentityAndMaterial(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "state.db")
	store, err := Open(ctx, path, "")
	if err != nil {
		t.Fatal(err)
	}
	state := domain.EmptyState()
	state.SecretAssets = []domain.Object{{"id": "existing", "assetType": "git_token", "purpose": "git_auth", "secretRef": "existing-ref"}}
	if err = store.ReplaceState(ctx, state); err != nil {
		t.Fatal(err)
	}
	if err = store.UpsertSecretMaterial(ctx, "existing-ref", "example-value"); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(ctx, path, "")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	state, err = store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	asset := state.SecretAssets[0]
	revision := domain.StringValue(asset["materialRef"])
	if asset["id"] != "existing" || asset["secretRef"] != "existing-ref" || revision == "" || revision == "existing-ref" {
		t.Fatal("迁移改变了资产身份或缺少不可变修订")
	}
	value, err := store.GetSecretMaterial(ctx, revision)
	if err != nil || value != "example-value" {
		t.Fatal("迁移未保存材料")
	}
	if err = store.UpsertSecretMaterial(ctx, "existing-ref", "example-new-value"); err != nil {
		t.Fatal(err)
	}
	if value, _ = store.GetSecretMaterial(ctx, revision); value != "example-value" {
		t.Fatal("修订被后续材料覆盖")
	}
	if err = store.bootstrap(ctx); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.SecretAssets[0]["materialRef"] != revision {
		t.Fatal("重启重复创建修订")
	}
}
