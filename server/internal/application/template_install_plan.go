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
		if len(input.SlotServers) > 0 {
			runtimeServers = uniqueStrings(templateMapValues(input.SlotServers))
		} else {
			runtimeServers = []string{manager}
		}
	} else if len(input.SlotServers) > 0 {
		runtimeServers = uniqueStrings(append(runtimeServers, templateMapValues(input.SlotServers)...))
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
		servers = append(servers, domain.Object{"id": id, "name": server["name"], "clusterId": metrics["swarmClusterId"], "nodeId": metrics["swarmNodeId"], "connectionRevision": inventoryConnection(server)})
	}
	cfg := domain.CloneObjectWithoutUserReferences(objectMapFromAny(template["config"]))
	if configuredRuntimeKind(cfg) == runtimeKindSwarm {
		metrics := serverRuntimeMetrics(findObject(state.Servers, manager))
		cluster := stringValue(metrics["swarmClusterId"])
		if cluster == "" || !templateManagerAvailable(metrics) {
			return nil, errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
		}
		for _, id := range runtimeServers {
			if id != "" && serverRuntimeMetrics(findObject(state.Servers, id))["swarmClusterId"] != cluster {
				return nil, errors.New("APPLICATION_TEMPLATE_CLUSTER_MISMATCH")
			}
		}
	} else if configuredRuntimeKind(cfg) == runtimeKindDocker && (len(runtimeServers) != 1 || manager != runtimeServers[0]) {
		return nil, errors.New("APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED")
	}
	steps, err := templatePluginSteps(state, template, input)
	if err != nil {
		return nil, err
	}
	// 只有显式声明的提供者才能执行模板，缺少能力时保留模板供编辑。
	var provider domain.Object
	source := objectMapFromAny(cfg["sourceConfig"])
	buildReady := source["provider"] != "git"
	for _, step := range steps {
		caps := objectStringSlice(step["capabilities"])
		if step["role"] == "runtime" && step["serverId"] == manager && slices.Contains(caps, "application-deployment") {
			if provider != nil {
				return nil, errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
			}
			provider = step
			if objectMapFromAny(step["packageSnapshot"])["builtin"] != true && stringValue(step["action"]) == "" {
				return nil, errors.New("APPLICATION_TEMPLATE_PROVIDER_REQUIRED")
			}
		}
		if step["serverId"] == input.Roles["build"] && slices.Contains(caps, "jenkins-build") && objectMapFromAny(step["config"])["role"] == "build" {
			buildReady = true
		}
	}
	if provider == nil || !buildReady {
		return nil, errors.New("APPLICATION_TEMPLATE_PROVIDER_REQUIRED")
	}
	if provider["action"] != nil {
		if len(input.SecretBindings) > 0 || source["provider"] == "git" {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		manifest, err := pluginManifest(objectMapFromAny(provider["packageSnapshot"]))
		if err != nil {
			return nil, err
		}
		slotAssignments, err := providerSlotAssignments(cfg, input, runtimeServers, manager)
		if err != nil {
			return nil, err
		}
		arguments := providerArgumentsWithSlots(input.ApplicationID, "dep_preview", strings.TrimSpace(input.Name), slotAssignments)
		if len(slotAssignments) > 0 && !providerActionSupportsSlots(manifest, stringValue(provider["action"]), arguments) {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		if err := validatePluginAction(manifest, domain.Object{"status": "running", "permissions": provider["permissions"], "hostBindings": provider["hostBindings"]}, PluginOperationInput{PluginAction: stringValue(provider["action"]), Arguments: arguments}); err != nil {
			return nil, err
		}
		input.SlotServers = slotAssignments
		return finishTemplatePlan(state, template, asset, input, domain.Object{}, servers, steps)
	}
	cfg["deploymentManagerServerId"], cfg["buildServerId"] = manager, input.Roles["build"]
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
	services := objectSlice(cfg["services"])
	if len(services) == 0 {
		services = []domain.Object{{"slotKey": "main"}}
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
	cfg["services"] = services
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
		// 只跳过同一目标上已经列入本次安装的能力，安装后仍执行完整发布预检。
		if templateWillProvide(steps, check) {
			continue
		}
		return nil, errors.New(check.Code)
	}
	return finishTemplatePlan(state, template, asset, input, cfg, servers, steps)
}

func templateWillProvide(steps []domain.Object, check runtimeReadinessCheck) bool {
	if strings.Contains(check.Code, "JENKINS") || check.Code == "DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED" {
		return templateInstallsBuild(steps, check.Target.ID)
	}
	if check.Code != "DEPLOYMENT_PLUGIN_NOT_RUNNING" {
		return false
	}
	return slices.ContainsFunc(steps, func(step domain.Object) bool {
		return step["serverId"] == check.Target.ID && step["pluginId"] == "iquops-deploy" && step["status"] == "install"
	})
}

func providerSlotAssignments(cfg domain.Object, input TemplateInstallInput, runtimeServers []string, manager string) (map[string]string, error) {
	if len(input.SlotServers) == 0 {
		if len(runtimeServers) != 1 || runtimeServers[0] != manager {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		return nil, nil
	}
	if len(runtimeServers) == 0 {
		return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
	}
	services := objectSlice(cfg["services"])
	if len(services) == 0 {
		services = []domain.Object{{"slotKey": "main"}}
	}
	allowed := map[string]bool{}
	assignments := map[string]string{}
	for _, service := range services {
		slot := stringValue(service["slotKey"])
		if slot == "" {
			slot = "main"
		}
		allowed[slot] = true
		// 与普通模板一致，未单独指定的槽位使用首个已确认运行节点。
		assignments[slot] = runtimeServers[0]
	}
	runtime := map[string]bool{}
	for _, id := range runtimeServers {
		runtime[id] = true
	}
	for slot, server := range input.SlotServers {
		if !allowed[slot] || !runtime[server] {
			return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
		}
		assignments[slot] = server
	}
	used := map[string]bool{}
	for _, server := range assignments {
		used[server] = true
	}
	if len(used) != len(runtime) {
		return nil, errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
	}
	return assignments, nil
}

func templateMapValues(values map[string]string) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		result = append(result, value)
	}
	return result
}

func cloneStringMap(values map[string]string) map[string]string {
	if values == nil {
		return nil
	}
	result := make(map[string]string, len(values))
	for key, value := range values {
		result[key] = value
	}
	return result
}

func finishTemplatePlan(state domain.State, template, asset domain.Object, input TemplateInstallInput, cfg domain.Object, servers, steps []domain.Object) (domain.Object, error) {
	plan := domain.Object{"template": template, "applicationId": input.ApplicationID, "projectId": asset["projectId"], "name": strings.TrimSpace(input.Name), "config": cfg, "servers": servers, "plugins": steps}
	if len(input.SlotServers) > 0 {
		plan["slotAssignments"] = cloneStringMap(input.SlotServers)
	}
	if input.ResumeOperationID != "" {
		previous := findTask(state.Tasks, input.ResumeOperationID)
		if previous == nil || previous.Action != templateInstallAction || previous.TargetID != input.ApplicationID || previous.Status != "failed" {
			return nil, errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
		}
		old := objectMapFromAny(previous.Payload["plan"])
		if old["name"] != plan["name"] || routeRevision(old["config"]) != routeRevision(plan["config"]) || routeRevision(old["template"]) != routeRevision(plan["template"]) {
			return nil, errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if old["projectId"] != plan["projectId"] || routeRevision(old["servers"]) != routeRevision(plan["servers"]) {
			return nil, errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if routeRevision(old["slotAssignments"]) != routeRevision(plan["slotAssignments"]) {
			return nil, errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		// 上次未走到的安装步骤仍使用已分配的标识，不能借恢复改为复用其他实例。
		oldSteps := objectSlice(old["plugins"])
		for i, step := range steps {
			if step["instanceId"] == nil && i < len(oldSteps) && oldSteps[i]["status"] == "install" {
				step["instanceId"] = oldSteps[i]["instanceId"]
			}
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
	if err := checkTemplateTargets(ctx, plan, false); err != nil {
		return nil, err
	}
	return domain.Object{"revision": routeRevision(plan), "plan": plan}, nil
}

func (r *Runtime) RequestTemplateInstall(ctx context.Context, id string, input TemplateInstallInput) (domain.Task, error) {
	var task domain.Task
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); err != nil {
			return err
		} else if reused {
			return checkTemplateTargets(ctx, objectMapFromAny(task.Payload["plan"]), true)
		}
		plan, err := templateInstallPlan(*state, id, input)
		if err != nil {
			return err
		}
		if input.Revision == "" || input.Revision != routeRevision(plan) {
			return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if err := checkTemplateTargets(ctx, plan, true); err != nil {
			return err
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
		steps = append(steps, step)
	}
	return routeRevision(steps)
}
