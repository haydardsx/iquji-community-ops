package application

import (
	"context"
	"github.com/haydardsx/iquji-community-ops/server/internal/releasecheck"
)

func (r *Runtime) CheckRelease(ctx context.Context) (releasecheck.Result, error) {
	return releasecheck.Check(ctx, r.Version)
}
