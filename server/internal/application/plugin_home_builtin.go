package application

import (
	"slices"
	"strconv"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 内置插件从同一份状态快照计算指标，展示条数不影响分母或最严重状态。
type homeCounts struct {
	total, running int
	status         string
	items          []domain.Object
}

func (c *homeCounts) add(status string, item domain.Object) {
	c.total++
	if status == "ready" {
		c.running++
	}
	rank := pluginHomeStatusRank(status)
	if rank > pluginHomeStatusRank(c.status) {
		c.status = status
	}
	// 异常优先，同级保持原顺序。只维护首页可见的五条记录。
	position := len(c.items)
	for position > 0 && pluginHomeStatusRank(stringValue(c.items[position-1]["status"])) < rank {
		position--
	}
	if position < 5 {
		c.items = slices.Insert(c.items, position, item)
		c.items = c.items[:min(len(c.items), 5)]
	}
}

func (c homeCounts) card(pluginID string) domain.Object {
	result := domain.Object{
		"target": pluginHomeTarget(pluginID, ""),
		"metric": domain.Object{"value": strconv.Itoa(c.total), "label": ""},
		"items":  c.items, "status": firstNonEmptyString(c.status, "ready"),
	}
	if c.total == 0 {
		result["items"] = []domain.Object{}
		result["status"] = "unavailable"
	} else {
		result["visual"] = domain.Object{"kind": "progress", "value": c.running, "max": c.total}
	}
	return result
}

func instanceHomeSummary(state domain.State, id string, instances []domain.Object) domain.Object {
	var counts homeCounts
	for _, instance := range instances {
		server := findObject(state.Servers, stringValue(instance["serverId"]))
		item := pluginHomeCardItem(instance, server, id)
		item["target"] = domain.Object{"page": "plugins", "search": domain.Object{
			"pluginId": id, "tab": "instances", "instanceId": stringValue(instance["id"]),
			"serverId": stringValue(instance["serverId"]),
		}}
		counts.add(pluginHomeSummaryStatus(instance), item)
	}
	return counts.card(id)
}

func deploymentHomeSummary(state domain.State) domain.Object {
	id := legacyCapabilityOwner["application-deployment"]
	var counts homeCounts
	for _, app := range state.Applications {
		status, secondary := "warning", "idle"
		switch applicationHealthStatus(app, state) {
		case "success":
			status, secondary = "ready", "running"
		case "danger":
			status, secondary = "error", "failed"
		}
		deploymentID := stringValue(app["id"])
		name := firstNonEmptyString(stringValue(app["name"]), deploymentID)
		if label := stringValue(app["deploymentName"]); label != "" {
			name += " · " + label
		}
		counts.add(status, domain.Object{
			"id": deploymentID, "label": name, "secondary": secondary, "status": status,
			"target": domain.Object{"page": "plugins", "search": domain.Object{
				"pluginId": id, "projectId": stringValue(app["projectId"]), "deploymentId": deploymentID, "section": "runtime",
			}},
		})
	}
	result := counts.card(id)
	if trend := successfulReleases(state.OperationRuns, time.Now()); trend != nil && counts.total > 0 {
		result["visual"] = domain.Object{"kind": "sparkline", "points": trend}
	}
	return result
}

// 从早到晚按连续七个 24 小时区间统计已完成的发布。无有效记录时保留运行占比。
func successfulReleases(runs []domain.OperationRun, now time.Time) []int {
	const day = 24 * time.Hour
	start := now.Add(-7 * day)
	var points []int
	for _, run := range runs {
		if run.Status != "succeeded" || (run.Action != string(domain.TaskActionDeployApplication) && run.Action != string(domain.TaskActionRequestJenkinsRelease)) {
			continue
		}
		completed, err := time.Parse(time.RFC3339Nano, run.UpdatedAt)
		if err != nil || !completed.After(start) || completed.After(now) {
			continue
		}
		if points == nil {
			points = make([]int, 7)
		}
		points[6-int(now.Sub(completed)/day)]++
	}
	return points
}

func tunnelHomeSummary(state domain.State) domain.Object {
	id := legacyCapabilityOwner["tunnel-server"]
	var counts homeCounts
	for _, tunnel := range state.FrpTunnels {
		status := frpTunnelStatusStopped
		if runs := domain.FrpTunnelRunsFor(state.FrpTunnelRuns, tunnel.ID); len(runs) > 0 {
			status = publicTunnelStatus(runs[0].Status)
		}
		tone := "warning"
		switch status {
		case frpTunnelStatusRunning:
			tone = "ready"
		case frpTunnelStatusFailed, frpTunnelStatusCleanupRequired:
			tone = "error"
		}
		counts.add(tone, domain.Object{
			"id": tunnel.ID, "label": tunnel.Name, "status": tone, "secondary": string(status),
			"target": domain.Object{"page": "plugins", "search": domain.Object{"pluginId": id, "tab": "tunnels", "tunnelId": tunnel.ID}},
		})
	}
	return counts.card(id)
}

func healthHomeSummary(state domain.State) domain.Object {
	resources := []domain.Object{}
	id := legacyCapabilityOwner["host-monitoring"]
	now := time.Now()
	var counts homeCounts
	for _, server := range state.Servers {
		serverID := stringValue(server["id"])
		agent := monitoringAgentView(findObjectBy(state.MonitoringAgents, "serverId", serverID), now)
		connection := monitoringServerConnectionStatus(server, agent, now)
		sample := latestMetricSample(state, serverID, "server", serverID)
		row := domain.Object{"serverId": serverID, "serverName": firstNonEmptyString(stringValue(server["name"]), serverID), "agentStatus": firstNonEmptyString(stringValue(agent["status"]), "not_installed"), "sampleStatus": monitoringSampleStatus(stringValue(sample["sampledAt"]), now)}
		for _, key := range []string{"cpuPercent", "memoryPercent", "diskPercent", "networkReceivedBytes", "networkSentBytes"} {
			copyNumericMetric(row, objectMapFromAny(sample["values"]), key)
		}
		resources = append(resources, row)
		status := "warning"
		if connection == "online" {
			status = "ready"
		}
		counts.add(status, domain.Object{
			"id": serverID, "label": firstNonEmptyString(stringValue(server["name"]), serverID), "status": status, "secondary": connection,
			"target": domain.Object{"page": "plugins", "search": domain.Object{"pluginId": id, "tab": "monitoring", "serverId": serverID}},
		})
	}
	result := counts.card(id)
	result["metric"] = domain.Object{"value": strconv.Itoa(counts.running) + "/" + strconv.Itoa(counts.total), "label": ""}
	result["resources"] = resources
	delete(result, "visual")
	return result
}
