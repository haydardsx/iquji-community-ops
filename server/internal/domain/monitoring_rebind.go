package domain

const TaskActionRebindMonitoringAgent TaskAction = "rebind_monitoring_agent"

// 未恢复的远端配置继续占用原资源；只有显式恢复请求可以接续同一事务。
func monitoringRebindBlocker(state State, candidate Task) (string, string) {
	for _, task := range state.Tasks {
		if task.Action != string(TaskActionRebindMonitoringAgent) || task.ID == candidate.ID || IsTaskActive(task.Status) {
			continue
		}
		phase := StringValue(ObjectFromAny(task.Payload["monitoringRebind"])["phase"])
		if phase != "prepared" && phase != "remote_changed" && phase != "recovery_required" {
			continue
		}
		if candidate.Action == string(TaskActionRebindMonitoringAgent) && StringValue(candidate.Payload["recoveryOperationId"]) != "" {
			transactionID := StringValue(ObjectFromAny(candidate.Payload["monitoringRebind"])["transactionId"])
			if transactionID != "" && ObjectFromAny(task.Payload["monitoringRebind"])["transactionId"] == transactionID {
				continue
			}
		}
		if TaskLocksConflict(TaskResources(state, candidate), TaskResources(state, task)) {
			return task.ID, "等待监控 Agent 重绑定恢复"
		}
	}
	return "", ""
}

func isMonitoringRebindDiagnosticCode(code string) bool {
	switch code {
	case "MONITORING_REBIND_COMMIT_UNCERTAIN", "MONITORING_REBIND_IDENTITY_INVALID", "MONITORING_REBIND_OWNER_CONFLICT", "MONITORING_REBIND_TARGET_INSTALLED",
		"MONITORING_REBIND_INPUT_INVALID", "MONITORING_REBIND_CHANGED", "MONITORING_REBIND_POLL_ACTIVE",
		"MONITORING_REBIND_LIVE_REPORT_REQUIRED", "MONITORING_REBIND_EVIDENCE_INVALID", "MONITORING_REBIND_RECOVERY_REQUIRED", "MONITORING_REBIND_RECOVERY_INVALID":
		return true
	}
	return false
}
