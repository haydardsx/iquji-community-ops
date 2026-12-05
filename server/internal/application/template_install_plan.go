package application

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const templateInstallAction = "install_application_template"

// 安装输入只绑定本地资产身份，模板文件不携带这些身份或秘密材料。
type TemplateInstallInput struct {
	ApplicationID     string            `json:"applicationId"`
	Name              string            `json:"name"`
	Roles             map[string]string `json:"roles"`
	RuntimeServerIDs  []string          `json:"runtimeServerIds"`
	SlotServers       map[string]string `json:"slotServers"`
	SecretBindings    map[string]string `json:"secretBindings"`
	PluginBindings    []domain.Object   `json:"pluginBindings"`
	Revision          string            `json:"revision"`
	ResumeOperationID string            `json:"resumeOperationId,omitempty"`
}

func templateInstallPlan(state domain.State, templateID string, input TemplateInstallInput) (domain.Object, error) {
	template := findObject(state.ApplicationTemplates, templateID)
	asset := findObject(state.ApplicationAssets, input.ApplicationID)
	if template == nil {
		return nil, errors.New("APPLICATION_TEMPLATE_NOT_FOUND")
	}
	if asset == nil {
		return nil, errors.New("APPLICATION_NOT_FOUND")
	}
	if strings.TrimSpace(input.Name) == "" || len(input.Name) > 120 {
		return nil, errors.New("DEPLOYMENT_NAME_INVALID")
	}
	if err := validateApplicationTemplate(template); err != nil {
		return nil, err
	}
	manager := input.Roles["runtime"]
	if manager == "" {
		return nil, errors.New("DEPLOYMENT_MANAGER_NOT_FOUND")
	}
	runtimeServers := uniqueStrings(input.RuntimeServerIDs)
	if len(runtimeServers) == 0 {
		runtimeServers = []string{manager}
	}
	servers := []domain.Object{}
	ids := append([]string{}, runtimeServers...)
	for role, id := range input.Roles {
		if !slices.Contains([]string{"runtime", "gateway", "build"}, role) {
			return nil, errors.New("APPLICATION_TEMPLATE_ROLE_INVALID")
		}
		if id != "" {
			ids = append(ids, id)
		}
	}
	ids = uniqueStrings(ids)
	slices.Sort(ids)
	for _, id := range ids {
		server := findObject(state.Servers, id)
		if server == nil || !serverAvailableToProject(server, stringValue(asset["projectId"])) {
			return nil, errors.New("APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT")
		}
		metrics := serverRuntimeMetrics(server)
		if metrics["ssh"] != true || metrics["docker"] != true {
			return nil, errors.New("APPLICATION_TEMPLATE_SERVER_NOT_READY")
		}
		servers = append(servers, domain.Object{"id": id, "name": server["name"], "clusterId": metrics["swarmClusterId"], "nodeId": metrics["swarmNodeId"]})
	}
	metrics := serverRuntimeMetrics(findObject(state.Servers, manager))
	cluster := stringValue(metrics["swarmClusterId"])
	if cluster == "" || metrics["swarmRole"] != "manager" || metrics["swarmControlAvailable"] != true {
		return nil, errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
	}
	for _, id := range append(append([]string{}, runtimeServers...), input.Roles["gateway"]) {
		if id != "" && serverRuntimeMetrics(findObject(state.Servers, id))["swarmClusterId"] != cluster {
			return nil, errors.New("APPLICATION_TEMPLATE_CLUSTER_MISMATCH")
		}
	}
	cfg := domain.CloneObjectWithoutUserReferences(objectMapFromAny(template["config"]))
	cfg["deploymentManagerServerId"], cfg["gatewayServerId"], cfg["buildServerId"] = manager, input.Roles["gateway"], input.Roles["build"]
	cfg["placement"] = domain.Object{"eligibleServerIds": runtimeServers}
	source := objectMapFromAny(cfg["sourceConfig"])
	allowedBindings := map[string]bool{}
	if source["provider"] == "git" {
		allowedBindings["source"] = true
	}
	if ref := input.SecretBindings["source"]; ref != "" {
		source["authSecretRef"] = ref
	}
	for _, v := range objectSlice(cfg["environmentVariables"]) {
		key := templateVariableBinding(v)
		if v["valueSource"] == "secret_ref" {
			allowedBindings[key] = true
		}
		if ref := input.SecretBindings[key]; ref != "" {
			v["secretRef"] = ref
		}
	}
	for key, ref := range input.SecretBindings {
		if !allowedBindings[key] {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		if ref != "" && findObjectBy(state.SecretAssets, "secretRef", ref) == nil {
			return nil, errors.New("APPLICATION_SECRET_NOT_FOUND")
		}
	}
	swarm := objectMapFromAny(cfg["swarmRuntime"])
	services := objectSlice(swarm["services"])
	if len(services) == 0 {
		services = []domain.Object{{"slotKey": "main", "replicas": 1}}
	}
	slots := map[string]bool{}
	for _, s := range services {
		slot := stringValue(s["slotKey"])
		slots[slot] = true
		id := input.SlotServers[slot]
		if id == "" {
			id = runtimeServers[0]
		}
		if !slices.Contains(runtimeServers, id) {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		s["serverId"] = id
	}
	for slot := range input.SlotServers {
		if !slots[slot] {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
	}
	swarm["services"] = services
	steps, err := templatePluginSteps(state, template, input)
	if err != nil {
		return nil, err
	}
	// 使用固定预览身份完成配置校验，随机主键只在确认后分配。
	previewState := state
	previewState.Applications = append([]domain.Object{}, state.Applications...)
	previewState.ApplicationDeploymentConfigs = append([]domain.Object{}, state.ApplicationDeploymentConfigs...)
	previewApp := domain.Object{"id": "template-preview", "projectId": asset["projectId"], "name": asset["name"]}
	if err := createTemplateDraft(&previewState, previewApp, cfg); err != nil {
		return nil, err
	}
	normalized := findObjectBy(previewState.ApplicationDeploymentConfigs, "applicationId", "template-preview")
	if err := normalizeApplicationConfiguration(previewState, previewApp, normalized, false); err != nil {
		return nil, err
	}
	previewState.Applications = append(previewState.Applications, previewApp)
	checks := deploymentRuntimeReadiness(previewState, normalized)
	for _, check := range checks {
		if check.Passed {
			continue
		}
		// Jenkins 是本次安装的显式步骤，安装后仍执行完整发布预检。
		if strings.Contains(check.Code, "JENKINS") && templateInstallsBuild(steps, input.Roles["build"]) {
			continue
		}
		return nil, errors.New(check.Code)
	}
	plan := domain.Object{"template": template, "applicationId": input.ApplicationID, "projectId": asset["projectId"], "name": strings.TrimSpace(input.Name), "config": cfg, "servers": servers, "plugins": steps}
	if input.ResumeOperationID != "" {
		previous := findTask(state.Tasks, input.ResumeOperationID)
		if previous == nil || previous.Action != templateInstallAction || previous.TargetID != input.ApplicationID || previous.Status != "failed" {
			return nil, errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
		}
		old := objectMapFromAny(previous.Payload["plan"])
		if old["name"] != plan["name"] || routeRevision(old["config"]) != routeRevision(plan["config"]) || routeRevision(old["template"]) != routeRevision(plan["template"]) {
			return nil, errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if templatePluginPlanRevision(old["plugins"]) != templatePluginPlanRevision(plan["plugins"]) {
			return nil, errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		plan["deploymentId"], plan["releasePlanId"] = old["deploymentId"], old["releasePlanId"]
		plan["resumeOperationId"] = previous.ID
	}
	for _, existing := range state.Applications {
		if existing["parentApplicationId"] == input.ApplicationID && existing["deploymentName"] == plan["name"] && existing["id"] != plan["deploymentId"] {
			return nil, errors.New("DEPLOYMENT_NAME_CONFLICT")
		}
	}
	return plan, nil
}

func templateVariableBinding(v domain.Object) string {
	return firstNonEmptyString(stringValue(v["stage"]), "runtime") + ":" + firstNonEmptyString(stringValue(v["scope"]), "global") + ":" + stringValue(v["serviceSlotKey"]) + ":" + stringValue(v["key"])
}

func (r *Runtime) PreviewTemplateInstall(ctx context.Context, id string, input TemplateInstallInput) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	plan, err := templateInstallPlan(state, id, input)
	if err != nil {
		return nil, err
	}
	return domain.Object{"revision": routeRevision(plan), "plan": plan}, nil
}

func (r *Runtime) RequestTemplateInstall(ctx context.Context, id string, input TemplateInstallInput) (domain.Task, error) {
	var task domain.Task
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		plan, err := templateInstallPlan(*state, id, input)
		if err != nil {
			return err
		}
		if input.Revision == "" || input.Revision != routeRevision(plan) {
			return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		for _, step := range objectSlice(plan["plugins"]) {
			if step["instanceId"] == nil {
				step["instanceId"] = domain.NewID("plugin")
			}
		}
		if stringValue(plan["deploymentId"]) == "" {
			plan["deploymentId"] = domain.NewID("dep")
		}
		task = newTask(templateInstallAction, "application_asset", input.ApplicationID, stringValue(plan["name"]), domain.Object{"plan": plan, "projectId": plan["projectId"], "templateId": id})
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

// 恢复允许已安装步骤变为复用，但不允许更换包、节点、配置或授权。
func templatePluginPlanRevision(value any) string {
	steps := []domain.Object{}
	for _, item := range objectSlice(value) {
		step := cloneObject(item)
		delete(step, "status")
		delete(step, "instanceId")
		steps = append(steps, step)
	}
	return routeRevision(steps)
}
