package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type MonitoringAgentRebindInput struct {
	SourceAgentID       string `json:"sourceAgentId"`
	Revision            string `json:"revision"`
	RequestKey          string `json:"requestKey"`
	RecoveryOperationID string `json:"recoveryOperationId,omitempty"`
}

// MonitoringAgentRebindCandidates 只列出失去服务器归属的历史 Agent；不据此推断远端所有权。
func (r *Runtime) MonitoringAgentRebindCandidates(ctx context.Context, serverID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if findObject(state.Servers, serverID) == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	items := []domain.Object{}
	for _, agent := range state.MonitoringAgents {
		if _, err := monitoringRebindIdentity(state, serverID, stringValue(agent["id"])); err == nil {
			item := domain.Object{"id": agent["id"], "serverId": agent["serverId"], "version": agent["version"], "installedAt": agent["installedAt"]}
			for _, task := range state.Tasks {
				if task.Action == string(domain.TaskActionRebindMonitoringAgent) && task.TargetID == serverID && task.Payload["sourceAgentId"] == agent["id"] && !domain.IsTaskActive(task.Status) {
					if recovery := monitoringRebindRecoveryView(task); recovery != nil {
						item["recovery"] = recovery
					}
				}
			}
			items = append(items, item)
		}
	}
	return domain.Object{"items": items}, nil
}

func monitoringRebindIdentity(state domain.State, serverID, sourceID string) (domain.Object, error) {
	server, source := findObject(state.Servers, serverID), findObject(state.MonitoringAgents, sourceID)
	if server == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	oldID := stringValue(source["serverId"])
	if source == nil || oldID == "" || oldID == serverID || findObject(state.Servers, oldID) != nil {
		return nil, errors.New("MONITORING_REBIND_IDENTITY_INVALID")
	}
	if source["status"] == "not_installed" || source["status"] == "uninstalled" {
		return nil, errors.New("MONITORING_REBIND_IDENTITY_INVALID")
	}
	if stringValue(source["pluginInstanceId"]) != "" {
		return nil, errors.New("MONITORING_REBIND_OWNER_CONFLICT")
	}
	target := findObjectBy(state.MonitoringAgents, "serverId", serverID)
	if target != nil && (target["status"] != "not_installed" || stringValue(target["pluginInstanceId"]) != "") {
		return nil, errors.New("MONITORING_REBIND_TARGET_INSTALLED")
	}
	for _, agent := range state.MonitoringAgents {
		if agent["serverId"] == oldID && agent["id"] != sourceID {
			return nil, errors.New("MONITORING_REBIND_OWNER_CONFLICT")
		}
	}
	for _, instance := range state.PluginInstances {
		if instance["pluginId"] == "iquops-health" && instance["serverId"] == oldID && instance["status"] != "uninstalled" {
			return nil, errors.New("MONITORING_REBIND_OWNER_CONFLICT")
		}
	}
	if stringValue(server["sshHostFingerprint"]) == "" {
		return nil, errors.New("SSH_HOST_KEY_TRUST_REQUIRED")
	}
	identity := domain.Object{"source": source, "target": target, "serverId": serverID}
	for _, field := range []string{"publicHost", "port", "sshUser", "sshHostFingerprint", "secretAssetIds", "connectionProxy"} {
		identity[field] = server[field]
	}
	return identity, nil
}

// PreviewMonitoringAgentRebind 不写任务、Agent、远端配置或指标；缺现场身份凭据即阻断。
func (r *Runtime) PreviewMonitoringAgentRebind(ctx context.Context, serverID, sourceID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	identity, err := monitoringRebindIdentity(state, serverID, sourceID)
	if err != nil {
		return nil, err
	}
	executor, ok := r.ServerRuntimeExecutor.(MonitoringAgentRebindExecutor)
	if !ok {
		return nil, errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	in, err := r.serverRuntimeExecutionInput(r.WithServerConnections(ctx), serverID, domain.Task{})
	if err != nil {
		return nil, err
	}
	source := objectMapFromAny(identity["source"])
	evidence, err := executor.PreviewMonitoringAgentRebind(ctx, in, stringValue(source["serverId"]))
	if err != nil {
		return nil, err
	}
	evidence["localRevision"] = monitoringRebindHash(identity)
	evidence["sourceAgentId"] = sourceID
	evidence["revision"] = monitoringRebindHash(evidence)
	evidence["installedAt"], evidence["createdAt"] = source["installedAt"], source["createdAt"]
	return evidence, nil
}

func (r *Runtime) RequestMonitoringAgentRebind(ctx context.Context, serverID string, input MonitoringAgentRebindInput) (domain.Task, error) {
	if input.SourceAgentID == "" || input.Revision == "" || input.RequestKey == "" {
		return domain.Task{}, errors.New("MONITORING_REBIND_INPUT_INVALID")
	}
	ctx = WithTaskRequest(ctx, input.RequestKey, monitoringRebindHash(domain.Object{"serverId": serverID, "sourceAgentId": input.SourceAgentID, "revision": input.Revision, "recoveryOperationId": input.RecoveryOperationID}))
	var task domain.Task
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return task, err
	}
	if reused, reuseErr := reuseTaskRequest(ctx, state, &task); reused || reuseErr != nil {
		return task, reuseErr
	}
	var preview domain.Object
	if input.RecoveryOperationID != "" {
		previous := findTask(state.Tasks, input.RecoveryOperationID)
		if previous == nil || previous.Action != "rebind_monitoring_agent" || previous.TargetID != serverID || domain.IsTaskActive(previous.Status) {
			return task, errors.New("MONITORING_REBIND_RECOVERY_INVALID")
		}
		preview = cloneObject(objectMapFromAny(previous.Payload["monitoringRebind"]))
		if preview["sourceAgentId"] != input.SourceAgentID || preview["revision"] != input.Revision || (preview["phase"] != "prepared" && preview["phase"] != "remote_changed" && preview["phase"] != "recovery_required") {
			return task, errors.New("MONITORING_REBIND_RECOVERY_INVALID")
		}
	} else {
		preview, err = r.PreviewMonitoringAgentRebind(ctx, serverID, input.SourceAgentID)
		if err != nil {
			return task, err
		}
		if preview["revision"] != input.Revision {
			return task, errors.New("MONITORING_REBIND_CHANGED")
		}
	}
	task = newTask("rebind_monitoring_agent", "server", serverID, stringValue(findObject(state.Servers, serverID)["name"]), map[string]any{"monitoringRebind": preview, "sourceAgentId": input.SourceAgentID, "oldServerId": preview["oldServerId"], "recoveryOperationId": input.RecoveryOperationID})
	if preview["transactionId"] == nil {
		preview["transactionId"] = task.ID
	}
	err = r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		identity, err := monitoringRebindIdentity(*state, serverID, input.SourceAgentID)
		if err != nil {
			return err
		}
		if monitoringRebindHash(identity) != preview["localRevision"] {
			return errors.New("MONITORING_REBIND_CHANGED")
		}
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeMonitoringAgentRebind(ctx context.Context, task domain.Task) (string, error) {
	ctx = domain.WithTaskClaim(r.WithServerConnections(ctx), task)
	executor, ok := r.ServerRuntimeExecutor.(MonitoringAgentRebindExecutor)
	if !ok {
		return "监控 Agent 重绑定执行器不可用", errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	checkpoint := cloneObject(objectMapFromAny(task.Payload["monitoringRebind"]))
	in, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		return "准备监控 Agent 重绑定失败", err
	}
	if checkpoint["phase"] != "committed" {
		state, loadErr := r.Store.LoadState(ctx)
		if loadErr != nil {
			return "读取 Agent 身份失败", loadErr
		}
		identity, identityErr := monitoringRebindIdentity(state, task.TargetID, stringValue(checkpoint["sourceAgentId"]))
		if identityErr != nil {
			return "Agent 身份已变化", identityErr
		}
		if monitoringRebindHash(identity) != checkpoint["localRevision"] {
			return "Agent 身份已变化", errors.New("MONITORING_REBIND_CHANGED")
		}
		for _, agent := range state.MonitoringAgents {
			if agent["serverId"] != task.TargetID && agent["serverId"] != checkpoint["oldServerId"] {
				continue
			}
			lease, _ := time.Parse(time.RFC3339Nano, stringValue(agent["pollLeaseUntil"]))
			if lease.After(time.Now()) {
				return "等待在途监控采集结束后重试", errors.New("MONITORING_REBIND_POLL_ACTIVE")
			}
		}
	}
	save := func(saveCtx context.Context, value domain.Object) error {
		return r.Store.MutateState(saveCtx, func(state *domain.State) error {
			return saveMonitoringRebindCheckpoint(state, task, value)
		})
	}
	commit := func(commitCtx context.Context, report domain.Object) error {
		commitErr := r.Store.MutateMonitoringAgentBinding(commitCtx, stringValue(checkpoint["oldServerId"]), task.TargetID, func(state *domain.State) error {
			identity, err := monitoringRebindIdentity(*state, task.TargetID, stringValue(checkpoint["sourceAgentId"]))
			if err != nil {
				return err
			}
			if monitoringRebindHash(identity) != checkpoint["localRevision"] {
				return errors.New("MONITORING_REBIND_CHANGED")
			}
			if report["serverId"] != task.TargetID || stringValue(report["sampledAt"]) == "" {
				return errors.New("MONITORING_AGENT_REPORT_INVALID")
			}
			applyMonitoringRebind(state, stringValue(checkpoint["sourceAgentId"]), stringValue(checkpoint["oldServerId"]), task.TargetID, report)
			completed := cloneObject(checkpoint)
			completed["phase"] = "committed"
			return saveMonitoringRebindCheckpoint(state, task, completed)
		})
		if commitErr == nil {
			return nil
		}
		// COMMIT 响应可能丢失；先读取持久检查点，不能把已提交身份的远端配置回滚。
		readCtx, cancel := context.WithTimeout(context.WithoutCancel(commitCtx), 5*time.Second)
		defer cancel()
		latest, readErr := r.Store.LoadState(readCtx)
		if readErr != nil {
			return errors.New("MONITORING_REBIND_COMMIT_UNCERTAIN")
		}
		if persisted := findTask(latest.Tasks, task.ID); persisted != nil && objectMapFromAny(persisted.Payload["monitoringRebind"])["phase"] == "committed" {
			return nil
		}
		return commitErr
	}
	if err = executor.RebindMonitoringAgent(ctx, in, checkpoint, stringValue(checkpoint["transactionId"]), save, commit); err != nil {
		return "监控 Agent 重绑定未完成", err
	}
	return "监控 Agent 身份与历史已重绑定，可在服务器监控中复用", nil
}

func saveMonitoringRebindCheckpoint(state *domain.State, task domain.Task, value domain.Object) error {
	current := findTask(state.Tasks, task.ID)
	if current == nil {
		return errors.New("TASK_NOT_FOUND")
	}
	current.Payload["monitoringRebind"] = cloneObject(value)
	transactionID := stringValue(value["transactionId"])
	if transactionID != "" {
		for i := range state.Tasks {
			previous := &state.Tasks[i]
			if previous.Action == string(domain.TaskActionRebindMonitoringAgent) && objectMapFromAny(previous.Payload["monitoringRebind"])["transactionId"] == transactionID {
				previous.Payload["monitoringRebind"] = cloneObject(value)
			}
		}
	}
	return nil
}

func applyMonitoringRebind(state *domain.State, sourceID, oldID, newID string, report domain.Object) {
	agents := state.MonitoringAgents[:0]
	for _, agent := range state.MonitoringAgents {
		if agent["serverId"] == newID && agent["id"] != sourceID {
			continue
		}
		if agent["id"] == sourceID {
			agent["serverId"], agent["status"], agent["updatedAt"] = newID, "online", domain.Now()
			agent["lifecycleAt"] = domain.Now()
			agent["lastHeartbeatAt"], agent["lastSampleAt"], agent["lastError"] = report["sampledAt"], report["sampledAt"], ""
			clearMonitoringPoll(agent)
		}
		agents = append(agents, agent)
	}
	state.MonitoringAgents = agents
	for _, records := range [][]domain.Object{state.MetricSamples, state.MetricAggregates} {
		for _, item := range records {
			if item["serverId"] == oldID {
				item["serverId"] = newID
			}
			if item["targetKind"] == "server" && item["targetId"] == oldID {
				item["targetId"] = newID
			}
			labels := objectMapFromAny(item["labels"])
			if labels["serverId"] == oldID {
				labels["serverId"] = newID
				item["labels"] = labels
			}
		}
	}
	for _, snapshot := range state.SwarmSnapshots {
		if snapshot["nodeId"] == oldID {
			snapshot["nodeId"] = newID
		}
		if snapshot["serverId"] == oldID {
			snapshot["serverId"] = newID
		}
		for _, node := range objectSlice(snapshot["nodes"]) {
			if node["id"] == oldID {
				node["id"] = newID
			}
			if node["serverId"] == oldID {
				node["serverId"] = newID
			}
		}
	}
	applyServerRuntimeMetrics(state, newID, domain.Object{"agent": true})
}

// 恢复入口仅暴露目标、修订和阶段，不泄露配置、认证材料或备份路径。
func monitoringRebindRecoveryView(task domain.Task) domain.Object {
	cp := objectMapFromAny(task.Payload["monitoringRebind"])
	phase := stringValue(cp["phase"])
	if phase != "prepared" && phase != "remote_changed" && phase != "recovery_required" {
		return nil
	}
	return domain.Object{"sourceAgentId": cp["sourceAgentId"], "oldServerId": cp["oldServerId"], "serverId": task.TargetID, "revision": cp["revision"], "fingerprint": cp["fingerprint"], "version": cp["version"], "wasRunning": cp["wasRunning"], "recoveryOperationId": task.ID, "phase": phase}
}
