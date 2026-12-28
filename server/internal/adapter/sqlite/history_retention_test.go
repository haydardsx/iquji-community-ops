package sqlite

import (
	"fmt"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestRetainStateOperationalHistoryKeepsNewestHistoryAndActiveWork(t *testing.T) {
	state := domain.EmptyState()
	for index := 0; index < metricSampleHistoryLimit+3; index++ {
		state.MetricSamples = append(state.MetricSamples, domain.Object{
			"id": fmt.Sprintf("metric_%05d", index), "sampledAt": time.Date(2026, 1, 1, 0, 0, index, 0, time.UTC).Format(time.RFC3339Nano),
		})
	}
	for index := 0; index < operationRunHistoryLimit+3; index++ {
		state.OperationRuns = append(state.OperationRuns, domain.OperationRun{
			ID: fmt.Sprintf("operation_%05d", index), Status: "succeeded",
		})
	}
	state.OperationRuns = append(state.OperationRuns, domain.OperationRun{ID: "operation_active", Status: "running"})
	for index := 0; index < taskHistoryLimit+3; index++ {
		state.Tasks = append(state.Tasks, domain.Task{ID: fmt.Sprintf("task_%05d", index), Status: "succeeded"})
	}
	state.Tasks = append(state.Tasks, domain.Task{ID: "task_active", Status: "executing"})

	retainStateOperationalHistory(&state)

	if len(state.MetricSamples) != metricSampleHistoryLimit || state.MetricSamples[0]["id"] != "metric_00003" || state.MetricSamples[len(state.MetricSamples)-1]["id"] != "metric_20002" {
		t.Fatal("指标历史没有稳定保留最新记录")
	}
	if len(state.OperationRuns) != operationRunHistoryLimit+1 || state.OperationRuns[len(state.OperationRuns)-1].ID != "operation_active" {
		t.Fatal("操作运行裁剪丢弃了活动记录或未裁剪最早终态记录")
	}
	if len(state.Tasks) != taskHistoryLimit+1 || state.Tasks[len(state.Tasks)-1].ID != "task_active" {
		t.Fatal("任务裁剪丢弃了活动记录或未裁剪最早终态记录")
	}
}
