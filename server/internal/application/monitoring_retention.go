package application

import (
	"sort"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const (
	monitoringRawRetention       = 24 * time.Hour
	monitoringAggregateRetention = 7 * 24 * time.Hour
	monitoringSampleLimit        = 20000
	monitoringSwarmSnapshotLimit = 5000
	monitoringAggregateLimit     = 10000
)

type monitoringHistoryEntry struct {
	item  domain.Object
	index int
	stamp time.Time
}

func pruneMonitoringHistory(state *domain.State, now time.Time) {
	state.MetricSamples = retainRecentMonitoringHistory(state.MetricSamples, "sampledAt", now.Add(-monitoringRawRetention), monitoringSampleLimit)
	state.SwarmSnapshots = retainRecentMonitoringHistory(state.SwarmSnapshots, "sampledAt", now.Add(-monitoringRawRetention), monitoringSwarmSnapshotLimit)
	state.MetricAggregates = retainRecentMonitoringHistory(state.MetricAggregates, "bucketStart", now.Add(-monitoringAggregateRetention), monitoringAggregateLimit)
}

func retainRecentMonitoringHistory(items []domain.Object, timeField string, cutoff time.Time, limit int) []domain.Object {
	entries := make([]monitoringHistoryEntry, 0, len(items))
	for index, item := range items {
		stamp, err := time.Parse(time.RFC3339Nano, stringValue(item[timeField]))
		if err == nil && stamp.Before(cutoff) {
			continue
		}
		entries = append(entries, monitoringHistoryEntry{item: item, index: index, stamp: stamp})
	}
	sort.SliceStable(entries, func(left, right int) bool {
		if entries[left].stamp.Equal(entries[right].stamp) {
			return entries[left].index < entries[right].index
		}
		return entries[left].stamp.Before(entries[right].stamp)
	})
	if len(entries) > limit {
		entries = entries[len(entries)-limit:]
	}
	result := make([]domain.Object, len(entries))
	for index, entry := range entries {
		result[index] = entry.item
	}
	return result
}
