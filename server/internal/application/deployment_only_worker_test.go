package application

import (
	"context"
	"encoding/json"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const exampleDeploymentDigest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

// 本地 SSH 替身只接受本例的发布和回读命令。服务名称、标签和容器参数均取自 Worker 实际提交的请求体。
type singleDeploymentRemote struct {
	commands, writes, reads, unexpected atomic.Int32
	spec                                atomic.Value
}

func (d *singleDeploymentRemote) run(command string, input io.Reader) (string, uint32) {
	d.commands.Add(1)
	spec, _ := d.spec.Load().(domain.Object)
	switch {
	case strings.Contains(command, "docker network inspect 'example'") && strings.Contains(command, "true|cluster_one"):
		return "network_one", 0
	case command == "docker info --format '{{.Swarm.NodeID}}'":
		return "node_one", 0
	case strings.HasPrefix(command, "docker node inspect 'node_one'"):
		return "ready|server_one", 0
	case command == "docker service ls --format '{{.Name}}'" && spec == nil:
		return "", 0
	case command == "docker info --format '{{json .RegistryConfig.Mirrors}}'":
		return "[]", 0
	case strings.HasPrefix(command, "docker pull 'nginx:stable'"):
		return exampleDeploymentDigest + "|linux/amd64|[\"nginx@" + exampleDeploymentDigest + "\"]", 0
	case strings.HasPrefix(command, "curl ") && strings.HasSuffix(command, "'http://localhost/services/create'"):
		var submitted domain.Object
		if json.NewDecoder(input).Decode(&submitted) != nil || d.writes.Add(1) != 1 {
			return "", 1
		}
		d.spec.Store(submitted)
		return `{"ID":"service_one"}`, 0
	case spec != nil && strings.HasPrefix(command, "docker service inspect --format ") && strings.Contains(command, shellQuote(stringValue(spec["Name"]))):
		return "created\ntask_one", 0
	case spec != nil && strings.HasPrefix(command, "docker inspect --type task ") && strings.Contains(command, "task_one"):
		return `[{"ID":"task_one","NodeID":"node_one","Status":{"State":"running","ContainerStatus":{"ContainerID":"container_one"}}}]`, 0
	case spec != nil && strings.HasPrefix(command, "docker container inspect 'container_one' "):
		return exampleDeploymentDigest + "|healthy", 0
	case spec != nil && command == "docker info --format '{{json .Swarm}}'":
		return `{"ControlAvailable":true,"LocalNodeState":"active","Cluster":{"ID":"cluster_one"}}`, 0
	case spec != nil && strings.HasPrefix(command, "docker service ls --filter ") && strings.Contains(command, "label=iquops.application-id="+stringValue(objectMapFromAny(spec["Labels"])["iquops.application-id"])):
		return "service_one", 0
	case spec != nil && command == "docker service inspect 'service_one'":
		data, _ := json.Marshal([]domain.Object{{"ID": "service_one", "Spec": spec}})
		d.reads.Add(1)
		return string(data), 0
	case spec != nil && strings.HasPrefix(command, "docker service ps --filter ") && strings.Contains(command, "'service_one'"):
		return "task_one", 0
	default:
		d.unexpected.Add(1)
		return "", 1
	}
}

func TestDeploymentOnlyTemplateWorkerUsesAuthorizedAssets(t *testing.T) {
	r, base, input := templateInstallFixture(t)
	ctx, cancel := context.WithTimeout(base, 20*time.Second)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, pkg := range builtinPackages() {
		if packageChoiceKey(pkg) == "iquops-deploy" {
			continue
		}
		task, err := r.RemovePluginPackage(ctx, stringValue(pkg["id"]))
		must(err)
		confirmAndRunTaskForTest(t, r, ctx, task.ID)
	}
	state := readState(t, ctx, r)
	available := allPluginPackages(state)
	if len(available) != 1 || packageChoiceKey(available[0]) != "iquops-deploy" {
		t.Fatal("未能单独保留部署插件")
	}
	remote := &singleDeploymentRemote{}
	_, host, key := runtimeProbeSSHWithInput(t, remote.run)
	const id = "server_one"
	metrics := serverRuntimeMetrics(findObject(state.Servers, id))
	r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{probeResult: domain.Object{"metrics": metrics}}
	_, err := r.UpdateObject(ctx, "servers", id, domain.Object{"publicHost": host["publicHost"], "port": host["port"], "projectIds": []string{domain.BuiltinProjectID}})
	must(err)
	trust, err := r.CheckServerConnection(ctx, id, nil)
	must(err)
	fingerprint := stringValue(trust["fingerprint"])
	_, err = r.CheckServerConnection(ctx, id, &fingerprint)
	must(err)
	secret := seedSecretAsset(t, ctx, r, domain.Object{"assetType": "secret", "name": "测试主机密钥", "secretValue": key})
	_, err = r.UpdateServerSecretAssets(ctx, id, []string{stringValue(secret["id"])})
	must(err)
	otherProject, err := r.CreateObject(ctx, "projects", "proj", domain.Object{"name": "未授权项目"})
	must(err)
	otherApp, err := r.SaveApplicationAsset(ctx, "", domain.Object{"name": "未授权应用", "projectId": otherProject["id"]})
	must(err)
	const templateID = "image-example"
	forbidden := input
	forbidden.ApplicationID = stringValue(otherApp["id"])
	if _, err = r.PreviewTemplateInstall(ctx, templateID, forbidden); err == nil || err.Error() != "APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT" {
		t.Fatal("未获服务器授权的项目能预览安装", err)
	}
	forbidden = input
	forbidden.PluginBindings = []domain.Object{{"pluginId": "iquops-deploy", "serverId": id, "permissions": []string{"deployment-adopt"}}}
	if _, err = r.PreviewTemplateInstall(ctx, templateID, forbidden); err == nil || err.Error() != "PLUGIN_PERMISSION_INVALID" {
		t.Fatal("安装时能额外申请历史部署接管权限", err)
	}
	sibling, err := r.SaveApplicationAsset(ctx, "", domain.Object{"name": "同项目其他应用", "projectId": domain.BuiltinProjectID})
	must(err)
	queue := func() domain.Task {
		t.Helper()
		preview, err := r.PreviewTemplateInstall(ctx, templateID, input)
		must(err)
		input.Revision = stringValue(preview["revision"])
		changed := input
		changed.ApplicationID = stringValue(sibling["id"])
		if _, err := r.RequestTemplateInstall(ctx, templateID, changed); err == nil || err.Error() != "APPLICATION_TEMPLATE_PREVIEW_CHANGED" {
			t.Fatal("其他应用复用了当前预览授权", err)
		}
		task, err := r.RequestTemplateInstall(ctx, templateID, input)
		must(err)
		if task.Status != "pending_confirmation" || task.TargetID != input.ApplicationID || remote.commands.Load() != 0 {
			t.Fatal("确认前触及远端或目标偏离已授权应用")
		}
		return task
	}
	revoked := queue()
	_, err = r.ConfirmTask(ctx, revoked.ID)
	must(err)
	_, err = r.UpdateObject(ctx, "servers", id, domain.Object{"projectIds": []string{stringValue(otherProject["id"])}})
	must(err)
	_, err = r.RunWorkerOnce(ctx)
	must(err)
	state = readState(t, ctx, r)
	denied, err := r.GetOperationRun(ctx, revoked.ID)
	must(err)
	if denied["status"] != "failed" || denied["errorCode"] != "APPLICATION_TEMPLATE_PREVIEW_CHANGED" || remote.commands.Load() != 0 || len(state.PluginInstances)+len(state.Applications)+len(state.ReleasePlans) != 0 {
		t.Fatal("撤销目标授权后未在写入前阻断", denied["status"], denied["errorCode"])
	}
	_, err = r.UpdateObject(ctx, "servers", id, domain.Object{"projectIds": []string{domain.BuiltinProjectID}})
	must(err)
	task := queue()
	confirmAndRunTaskForTest(t, r, ctx, task.ID)
	run, err := r.GetOperationRun(ctx, task.ID)
	must(err)
	if run["status"] != "succeeded" || remote.unexpected.Load() != 0 || remote.writes.Load() != 1 || remote.reads.Load() != 1 {
		t.Fatalf("部署未按预期提交和回读，状态 %v，错误 %v，命令 %d，额外 %d，提交 %d，回读 %d", run["status"], run["errorCode"], remote.commands.Load(), remote.unexpected.Load(), remote.writes.Load(), remote.reads.Load())
	}
	state = readState(t, ctx, r)
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["pluginId"] != "iquops-deploy" || state.PluginInstances[0]["status"] != "running" || len(allPluginPackages(state)) != 1 || len(objectStringSlice(state.PluginInstances[0]["permissions"])) != 0 {
		t.Fatal("安装后插件范围发生变化")
	}
	if len(state.Applications) != 1 || len(state.ReleasePlans) != 1 || len(state.ApplicationInstances) != 1 || len(state.JenkinsReleaseRuns)+len(state.GatewayRoutes)+len(state.Certificates)+len(state.MonitoringAgents)+len(state.FrpTunnels) != 0 {
		t.Fatal("单独部署未产生唯一部署记录，或启动了无关业务")
	}
	app, plan, instance := state.Applications[0], state.ReleasePlans[0], state.ApplicationInstances[0]
	deploymentID := objectMapFromAny(task.Payload["plan"])["deploymentId"]
	if app["id"] != deploymentID || app["parentApplicationId"] != input.ApplicationID || app["projectId"] != domain.BuiltinProjectID || app["status"] != "running" || plan["status"] != "succeeded" || plan["applicationId"] != deploymentID || plan["imageDigest"] != exampleDeploymentDigest {
		t.Fatal("应用资产、部署、发布计划或制品身份不一致")
	}
	spec := remote.spec.Load().(domain.Object)
	labels := objectMapFromAny(spec["Labels"])
	container := objectMapFromAny(objectMapFromAny(spec["TaskTemplate"])["ContainerSpec"])
	if labels["iquops.application-id"] != deploymentID || labels["iquops.release-plan"] != plan["id"] || container["Image"] != "nginx@"+exampleDeploymentDigest || len(objectStringSlice(container["Env"])) != 0 {
		t.Fatal("远端未收到确认的部署及制品，或收到多余材料")
	}
	if instance["applicationId"] != deploymentID || instance["serverId"] != id || instance["serviceId"] != "service_one" || instance["id"] != "task_one" || instance["status"] != "running" {
		t.Fatal("运行实例未登记到回读确认的服务器与部署")
	}
}
