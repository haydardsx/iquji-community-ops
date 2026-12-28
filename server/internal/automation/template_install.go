package automation

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 模板安装会操作多台服务器；应用授权不能扩大为任意服务器安装权限。
func templateServerCalls(input application.TemplateInstallInput) []Call {
	ids := append(append([]string{}, input.RuntimeServerIDs...), mapValues(input.Roles)...)
	ids = append(ids, mapValues(input.SlotServers)...)
	for _, binding := range input.PluginBindings {
		if id, ok := binding["serverId"].(string); ok {
			ids = append(ids, id)
		}
	}
	result := []Call{}
	for _, id := range ids {
		if id != "" {
			result = append(result, Call{Name: "plugin_install", Args: map[string]string{"target": id}})
		}
	}
	return result
}
func mapValues(values map[string]string) []string {
	result := []string{}
	for _, value := range values {
		result = append(result, value)
	}
	return result
}
func (s *Service) templateBusiness(ctx context.Context, c Client, call Call) (any, error) {
	var input application.TemplateInstallInput
	decoder := json.NewDecoder(strings.NewReader(call.Args["input"]))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
	}
	if input.ApplicationID != "" && input.ApplicationID != call.Args["target"] {
		return nil, errors.New("AUTOMATION_TARGET_INVALID")
	}
	input.ApplicationID = call.Args["target"]
	related := templateServerCalls(input)
	for _, binding := range input.PluginBindings {
		raw, _ := json.Marshal(binding["hostBindings"])
		var hosts []plugins.HostBinding
		if json.Unmarshal(raw, &hosts) != nil {
			return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
		}
		related = append(related, assetCalls(hosts)...)
	}
	if err := s.authorizeRelated(ctx, c, related); err != nil {
		return nil, err
	}
	ctx = s.withPluginTargets(ctx, c)
	if call.Name == "template_install_preview" {
		return s.runtime.PreviewTemplateInstall(ctx, call.Args["template"], input)
	}
	raw, _ := json.Marshal(call.Args)
	ctx = application.WithTaskRequest(ctx, "mcp-"+c.ID+"-"+tokenHash(call.Args["requestKey"]), tokenHash(call.Name+string(raw)))
	task, err := s.runtime.RequestTemplateInstall(ctx, call.Args["template"], input)
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
