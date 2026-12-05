package sqlite

import (
	"context"
	"database/sql"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 通用密钥允许原 Git、SSH 材料被应用引用；启动时补齐不可变修订，保持原 ID 与 secretRef。
func migrateGenericSecretRevisions(ctx context.Context, conn *sql.Conn, state *domain.State) error {
	for _, asset := range state.SecretAssets {
		ref := domain.StringValue(asset["secretRef"])
		if ref == "" || domain.StringValue(asset["materialRef"]) != "" || domain.StringValue(asset["pendingCreationOperationId"]) != "" {
			continue
		}
		revision := domain.NewID("appmaterial")
		inserted, err := conn.ExecContext(ctx, "INSERT INTO secret_materials (secret_ref,value,created_at,updated_at) SELECT ?,value,created_at,updated_at FROM secret_materials WHERE secret_ref=?", revision, ref)
		if err != nil {
			return err
		}
		count, err := inserted.RowsAffected()
		if err != nil {
			return err
		}
		if count == 1 {
			asset["materialRef"] = revision
			asset["revisionSecretRefs"] = append(domain.StringSliceFromAny(asset["revisionSecretRefs"]), revision)
		}
	}
	return nil
}
