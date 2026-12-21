package application

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

var pluginHomeSummarySchema = json.RawMessage(`{
	"type":"object",
	"required":["status","target"],
	"properties":{
		"status":{"type":"string","enum":["ready","warning","error","unavailable"]},
		"summary":{"type":"string","maxLength":240},
		"metric":{"type":"object","required":["value","label"],"properties":{"value":{"type":"string","minLength":1,"maxLength":48},"label":{"type":"string","minLength":1,"maxLength":80}},"additionalProperties":false},
		"target":{"type":"object","required":["kind"],"properties":{"kind":{"type":"string","enum":["workspace","instance"]},"instanceId":{"type":"string","minLength":1,"maxLength":120}},"additionalProperties":false},
		"items":{"type":"array","maxItems":5,"items":{"type":"object","required":["id","label"],"properties":{"id":{"type":"string","minLength":1,"maxLength":120},"label":{"type":"string","minLength":1,"maxLength":120},"secondary":{"type":"string","maxLength":160},"status":{"type":"string","maxLength":48}},"additionalProperties":false}}
	},
	"additionalProperties":false
}`)

func pluginHomeTarget(pluginID, instanceID string) domain.Object {
	search := domain.Object{"pluginId": pluginID}
	if instanceID != "" {
		search["instanceId"] = instanceID
	}
	return domain.Object{"page": "plugins", "search": search}
}

func pluginHomeSummaryStatus(instance domain.Object) string {
	switch stringValue(instance["status"]) {
	case "running":
		return "ready"
	case "failed", "error":
		return "error"
	default:
		return "warning"
	}
}

func (r *Runtime) readPluginHomeCardSummary(ctx context.Context, state domain.State, manifest plugins.Manifest, declaration plugins.HomeCard, instance domain.Object) (domain.Object, error) {
	if instance["status"] != "running" {
		return nil, errors.New("PLUGIN_INSTANCE_NOT_RUNNING")
	}
	var action *plugins.Action
	for index := range manifest.Actions {
		if manifest.Actions[index].ID == declaration.Action {
			action = &manifest.Actions[index]
			break
		}
	}
	if action == nil || !action.ReadOnly {
		return nil, errors.New("PLUGIN_HOME_ACTION_INVALID")
	}
	executor, ok := r.PluginExecutor.(ReadOnlyPluginActionExecutor)
	if !ok {
		return nil, errors.New("PLUGIN_HOME_ACTION_UNAVAILABLE")
	}
	server := findObject(state.Servers, stringValue(instance["serverId"]))
	if server == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	sshKey, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	arguments := domain.Object{}
	if err := plugins.ValidateValue(action.InputSchema, arguments); err != nil {
		return nil, err
	}
	input := PluginExecutionInput{
		OperationID:  domain.NewID("home"),
		Server:       cloneObject(server),
		SSHKey:       sshKey,
		Instance:     cloneObject(instance),
		Manifest:     manifest,
		Action:       "invoke_plugin_action",
		Config:       objectMapFromAny(instance["config"]),
		Permissions:  objectStringSlice(instance["permissions"]),
		PluginAction: declaration.Action,
		Arguments:    arguments,
	}
	result, err := executor.ExecuteReadOnlyPluginAction(ctx, input)
	if err != nil {
		return nil, err
	}
	if err = plugins.ValidateValue(pluginHomeSummarySchema, result); err != nil {
		return nil, errors.New("PLUGIN_HOME_SUMMARY_INVALID")
	}
	target := objectMapFromAny(result["target"])
	instanceTarget := ""
	if target["kind"] == "instance" {
		instanceTarget = stringValue(target["instanceId"])
		if instanceTarget != stringValue(instance["id"]) {
			return nil, errors.New("PLUGIN_HOME_TARGET_INVALID")
		}
	} else if target["instanceId"] != nil {
		return nil, errors.New("PLUGIN_HOME_TARGET_INVALID")
	}
	result["target"] = pluginHomeTarget(manifest.ID, instanceTarget)
	return result, nil
}

func mergePluginHomeCardSummaries(pluginID string, instances []domain.Object, summaries []domain.Object, failures int) domain.Object {
	status := "ready"
	if failures > 0 {
		status = "warning"
	}
	metricValues := []string{}
	metricLabel := ""
	metricLabelSet := false
	metricLabelSame := true
	summaryText := ""
	items := []domain.Object{}
	target := pluginHomeTarget(pluginID, "")
	targetSet := false
	for _, result := range summaries {
		candidate := stringValue(result["status"])
		if pluginHomeStatusRank(candidate) > pluginHomeStatusRank(status) {
			status = candidate
		}
		metric := objectMapFromAny(result["metric"])
		if metric["value"] != nil {
			metricValues = append(metricValues, stringValue(metric["value"]))
			if !metricLabelSet {
				metricLabel = stringValue(metric["label"])
				metricLabelSet = true
			} else if metricLabel != stringValue(metric["label"]) {
				metricLabelSame = false
			}
		}
		if summaryText == "" {
			summaryText = stringValue(result["summary"])
		}
		instanceID := stringValue(result["_instanceId"])
		if !targetSet {
			if resultTarget := objectMapFromAny(result["target"]); resultTarget != nil {
				target = resultTarget
				targetSet = true
			}
		}
		for _, entry := range objectSlice(result["items"]) {
			itemID := firstNonEmptyString(stringValue(entry["id"]), stringValue(entry["label"]))
			items = append(items, domain.Object{
				"id":        instanceID + ":" + itemID,
				"label":     entry["label"],
				"secondary": entry["secondary"],
				"status":    entry["status"],
				"target":    objectMapFromAny(result["target"]),
			})
			if len(items) == 5 {
				break
			}
		}
		if len(items) == 5 {
			break
		}
	}
	if failures == len(instances) && len(instances) > 0 {
		status = "unavailable"
	}
	metric := domain.Object{"value": strconv.Itoa(len(instances)), "label": ""}
	if len(metricValues) == 1 {
		metric = domain.Object{"value": metricValues[0], "label": metricLabel}
	} else if len(metricValues) > 1 && metricLabelSame {
		total, valid := 0, true
		for _, value := range metricValues {
			count, err := strconv.Atoi(value)
			if err != nil {
				valid = false
				break
			}
			total += count
		}
		if valid {
			metric = domain.Object{"value": strconv.Itoa(total), "label": metricLabel}
		}
	}
	if len(instances) == 0 {
		metric["label"] = ""
	}
	return domain.Object{"status": status, "metric": metric, "summary": summaryText, "items": items, "target": target}
}

func pluginHomeStatusRank(status string) int {
	switch status {
	case "error":
		return 3
	case "unavailable":
		return 2
	case "warning":
		return 1
	default:
		return 0
	}
}

func pluginHomeCardItem(instance domain.Object, server domain.Object, pluginID string) domain.Object {
	return domain.Object{
		"id":        stringValue(instance["id"]),
		"label":     firstNonEmptyString(stringValue(server["name"]), stringValue(instance["serverId"])),
		"secondary": stringValue(instance["status"]),
		"status":    pluginHomeSummaryStatus(instance),
		"target":    pluginHomeTarget(pluginID, stringValue(instance["id"])),
	}
}

func pluginHomeCardData(ctx context.Context, runtime *Runtime, state domain.State, manifest plugins.Manifest, declaration plugins.HomeCard, instances []domain.Object, builtin bool) domain.Object {
	if builtin || !hasRunningPluginHomeInstance(instances) {
		status := "ready"
		items := []domain.Object{}
		for _, instance := range instances {
			itemStatus := pluginHomeSummaryStatus(instance)
			if pluginHomeStatusRank(itemStatus) > pluginHomeStatusRank(status) {
				status = itemStatus
			}
			server := findObject(state.Servers, stringValue(instance["serverId"]))
			items = append(items, pluginHomeCardItem(instance, server, manifest.ID))
		}
		return domain.Object{"status": status, "metric": domain.Object{"value": strconv.Itoa(len(instances)), "label": ""}, "items": items, "target": pluginHomeTarget(manifest.ID, "")}
	}
	summaries := []domain.Object{}
	failures := 0
	for _, instance := range instances {
		result, err := runtime.readPluginHomeCardSummary(ctx, state, manifest, declaration, instance)
		if err != nil {
			failures++
			continue
		}
		result["_instanceId"] = stringValue(instance["id"])
		summaries = append(summaries, result)
	}
	return mergePluginHomeCardSummaries(manifest.ID, instances, summaries, failures)
}

func hasRunningPluginHomeInstance(instances []domain.Object) bool {
	for _, instance := range instances {
		if instance["status"] == "running" {
			return true
		}
	}
	return false
}

func pluginHomeCardObject(manifest plugins.Manifest, declaration plugins.HomeCard, data domain.Object) domain.Object {
	card := domain.Object{
		"id":          "plugin." + manifest.ID + "." + declaration.ID,
		"owner":       "plugin",
		"pluginId":    manifest.ID,
		"title":       declaration.Title,
		"description": declaration.Description,
		"defaultSize": declaration.DefaultSize,
		"status":      data["status"],
		"metric":      data["metric"],
		"summary":     data["summary"],
		"items":       data["items"],
		"target":      data["target"],
	}
	if stringValue(data["summary"]) == "" {
		delete(card, "summary")
	}
	return card
}
