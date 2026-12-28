package sqlite

import (
	"sort"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const (
	metricSampleHistoryLimit    = 20000
	swarmSnapshotHistoryLimit   = 5000
	metricAggregateHistoryLimit = 10000
	runtimeLogHistoryLimit      = 20000
	operationLogHistoryLimit    = 20000
	operationRunHistoryLimit    = 10000
	taskHistoryLimit            = 10000
)

type timestampedHistory[T any] struct {
	value T
	index int
	time  time.Time
}

func retainObjectHistory(items []domain.Object, field string, limit int) []domain.Object {
	return retainTimestampedHistory(items, limit, func(item domain.Object) string {
		return domain.StringValue(item[field])
	}, time.Time{})
}

func retainTimestampedHistory[T any](items []T, limit int, timestamp func(T) string, cutoff time.Time) []T {
	if len(items) <= limit && cutoff.IsZero() {
		return items
	}
	rows := make([]timestampedHistory[T], 0, len(items))
	for index, item := range items {
		stamp, _ := time.Parse(time.RFC3339Nano, timestamp(item))
		if !cutoff.IsZero() && !stamp.IsZero() && stamp.Before(cutoff) {
			continue
		}
		rows = append(rows, timestampedHistory[T]{value: item, index: index, time: stamp})
	}
	sort.SliceStable(rows, func(left, right int) bool {
		if rows[left].time.Equal(rows[right].time) {
			return rows[left].index < rows[right].index
		}
		return rows[left].time.Before(rows[right].time)
	})
	if limit >= 0 && len(rows) > limit {
		rows = rows[len(rows)-limit:]
	}
	result := make([]T, len(rows))
	for index, row := range rows {
		result[index] = row.value
	}
	return result
}

func retainStateOperationalHistory(state *domain.State) {
	state.MetricSamples = retainObjectHistory(state.MetricSamples, "sampledAt", metricSampleHistoryLimit)
	state.MetricAggregates = retainObjectHistory(state.MetricAggregates, "bucketStart", metricAggregateHistoryLimit)
	state.SwarmSnapshots = retainObjectHistory(state.SwarmSnapshots, "sampledAt", swarmSnapshotHistoryLimit)
	state.HealthSnapshots = retainObjectHistory(state.HealthSnapshots, "checkedAt", 2000)
	state.RuntimeLogs = retainTimestampedHistory(state.RuntimeLogs, runtimeLogHistoryLimit, func(item domain.RuntimeLog) string {
		return item.Timestamp
	}, time.Time{})
	state.OperationLogs = retainTimestampedHistory(state.OperationLogs, operationLogHistoryLimit, func(item domain.OperationLog) string {
		return item.Timestamp
	}, time.Time{})
	state.OperationRuns = retainOperationRuns(state.OperationRuns, operationRunHistoryLimit)
	state.Tasks = retainTasks(state.Tasks, taskHistoryLimit)
}

func retainOperationRuns(items []domain.OperationRun, limit int) []domain.OperationRun {
	terminalCount := 0
	for _, item := range items {
		if domain.IsOperationRunStatusTerminal(item.Status) {
			terminalCount++
		}
	}
	toSkip := max(terminalCount-limit, 0)
	result := make([]domain.OperationRun, 0, len(items))
	for _, item := range items {
		if domain.IsOperationRunStatusTerminal(item.Status) && toSkip > 0 {
			toSkip--
			continue
		}
		result = append(result, item)
	}
	return result
}

func retainTasks(items []domain.Task, limit int) []domain.Task {
	terminalCount := 0
	for _, item := range items {
		if !domain.IsTaskActive(item.Status) {
			terminalCount++
		}
	}
	toSkip := max(terminalCount-limit, 0)
	result := make([]domain.Task, 0, len(items))
	for _, item := range items {
		if !domain.IsTaskActive(item.Status) && toSkip > 0 {
			toSkip--
			continue
		}
		result = append(result, item)
	}
	return result
}
