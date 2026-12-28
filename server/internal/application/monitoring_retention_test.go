package application

import (
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestPruneMonitoringHistoryAppliesTimeRetention(t *testing.T) {
	now := time.Date(2026, 12, 24, 18, 0, 0, 0, time.UTC)
	state := domain.EmptyState()
	state.MetricSamples = []domain.Object{
		{"id": "sample_old", "sampledAt": now.Add(-25 * time.Hour).Format(time.RFC3339Nano)},
		{"id": "sample_recent", "sampledAt": now.Add(-23 * time.Hour).Format(time.RFC3339Nano)},
	}
	state.SwarmSnapshots = []domain.Object{
		{"id": "swarm_old", "sampledAt": now.Add(-25 * time.Hour).Format(time.RFC3339Nano)},
		{"id": "swarm_recent", "sampledAt": now.Add(-23 * time.Hour).Format(time.RFC3339Nano)},
	}
	state.MetricAggregates = []domain.Object{
		{"id": "aggregate_old", "bucketStart": now.Add(-8 * 24 * time.Hour).Format(time.RFC3339Nano)},
		{"id": "aggregate_recent", "bucketStart": now.Add(-6 * 24 * time.Hour).Format(time.RFC3339Nano)},
	}

	pruneMonitoringHistory(&state, now)

	if len(state.MetricSamples) != 1 || state.MetricSamples[0]["id"] != "sample_recent" {
		t.Fatal("指标样本没有按 24 小时保留期清理")
	}
	if len(state.SwarmSnapshots) != 1 || state.SwarmSnapshots[0]["id"] != "swarm_recent" {
		t.Fatal("Swarm 快照没有按 24 小时保留期清理")
	}
	if len(state.MetricAggregates) != 1 || state.MetricAggregates[0]["id"] != "aggregate_recent" {
		t.Fatal("监控聚合没有按 7 天保留期清理")
	}
}
