package application

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentManifestPortableConfigAndRemoteOwnership(t *testing.T) {
	state := domain.EmptyState()
	state.Projects = []domain.Object{{"id": "project_a", "name": "演示项目"}}
	state.Servers = []domain.Object{{"id": "new_id", "health": domain.Object{"metrics": domain.Object{"swarmRemoteServerId": "old_id", "swarmVerificationStatus": "verified"}}}}
	app := domain.Object{"id": "app_a", "projectId": "project_a", "name": "前端"}
	cfg := domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": "new_id", "sourceConfig": domain.Object{"provider": "git", "repositoryUrl": "https://example.invalid/a.git", "authSecretRef": "local-secret-id"}, "environmentVariables": []domain.Object{{"key": "DB_PASSWORD", "valueSource": "secret_ref", "secretRef": "local-secret-id"}, {"key": "PORT", "valueSource": "plain_text", "plainValue": "3000"}}, "services": []domain.Object{{"serviceName": "web", "serverId": "new_id", "slotKey": "main"}}, "containerConfig": domain.Object{"command": []string{"node", "app.js"}}}
	doc := buildDeploymentManifest(state, app, cfg)
	raw, err := encodedDeploymentManifest(doc)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(raw, "local-secret-id") || strings.Contains(raw, "new_id") || !strings.Contains(raw, "old_id") || !strings.Contains(raw, "3000") || !strings.Contains(raw, "app.js") {
		t.Fatal("可移植配置或凭据引用处理失败")
	}
	dec, err := decodeDeploymentManifest(raw, "app_a")
	if err != nil || dec["applicationName"] != "前端" {
		t.Fatalf("读取受管元数据失败 %v", err)
	}
	previous := domain.Object{"ID": "svc", "Version": domain.Object{"Index": 3}, "Spec": domain.Object{"Labels": domain.Object{deploymentLabel: raw}}}
	if checkDeploymentPredecessor(previous, domain.Object{"deploymentPredecessor": "stale"}, "new") == nil {
		t.Fatal("过期草稿覆盖远端修订")
	}
	if err := checkDeploymentPredecessor(previous, domain.Object{"deploymentPredecessor": manifestContentRevision(raw)}, "new"); err != nil {
		t.Fatal(err)
	}
	if err := checkDeploymentPredecessor(previous, domain.Object{
		"deploymentPredecessor":          "stale",
		"deploymentPredecessorRevisions": []string{manifestContentRevision(raw)},
	}, "new"); err != nil {
		t.Fatal("历史发布修订应可作为重试的前序版本", err)
	}
	if err := checkDeploymentPredecessor(previous, domain.Object{}, raw); err != nil {
		t.Fatal("同一修订的重试必须收敛")
	}
}

func TestDeploymentManifestPreservesDockerRuntimeAndRejectsMissingRuntimeKind(t *testing.T) {
	app := domain.Object{"id": "app_docker", "projectId": "project_a", "name": "静态站点"}
	dockerConfig := domain.Object{
		"runtimeKind": "docker", "sourceKind": "image", "deploymentManagerServerId": "server_a",
		"sourceConfig": domain.Object{"provider": "image", "image": "example.invalid/site:1"},
		"services":     []domain.Object{{"slotKey": "web", "serviceName": "site-web", "serverId": "server_a"}},
	}
	raw, err := encodedDeploymentManifest(buildDeploymentManifest(domain.EmptyState(), app, dockerConfig))
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := decodeDeploymentManifest(raw, "app_docker")
	if err != nil {
		t.Fatal("Docker 部署清单无法往返", err)
	}
	config := objectMapFromAny(decoded["config"])
	if config["runtimeKind"] != runtimeKindDocker || config["sourceKind"] != "image" {
		t.Fatalf("运行方式或来源类型未进入部署清单：%#v", config)
	}

	missingKind, err := encodedDeploymentManifest(buildDeploymentManifest(domain.EmptyState(), app, domain.Object{
		"deploymentManagerServerId": "server_a",
		"sourceConfig":              domain.Object{"provider": "image", "image": "example.invalid/site:1"},
	}))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := decodeDeploymentManifest(missingKind, "app_docker"); err == nil || err.Error() != "DEPLOYMENT_MANIFEST_INVALID" {
		t.Fatalf("部署清单缺失运行方式时应拒绝，不得推断为 Swarm：%v", err)
	}
}

func TestKnownDeploymentPredecessorRevisionsUseTerminalPlansForSameApplication(t *testing.T) {
	state := domain.EmptyState()
	state.Projects = []domain.Object{{"id": "project_a", "name": "基础服务"}}
	app := domain.Object{"id": "app_a", "projectId": "project_a", "name": "Runner"}
	config := domain.Object{"runtimeKind": "swarm",
		"deploymentManagerServerId": "server_a",
		"sourceConfig":              domain.Object{"provider": "image", "image": "gitea/runner:6.0.0"},
		"services":                  []domain.Object{{"slotKey": "main", "serviceName": "runner", "serverId": "server_a"}},
	}
	raw, err := encodedDeploymentManifest(buildDeploymentManifest(state, app, config))
	if err != nil {
		t.Fatal(err)
	}
	known := manifestContentRevision(raw)
	state.Applications = []domain.Object{{"id": "app_a", "discoveryRevision": "1234567890abcdef12345678"}}
	state.ReleasePlans = []domain.Object{
		{"applicationId": "app_a", "status": "failed", "deploymentManifest": raw},
		{"applicationId": "app_a", "status": "executing", "deploymentManifest": raw},
		{"applicationId": "app_other", "status": "failed", "deploymentManifest": raw},
	}
	revisions := knownDeploymentPredecessorRevisions(state, "app_a")
	if len(revisions) != 2 || revisions[0] != "1234567890abcdef12345678" || revisions[1] != known {
		t.Fatalf("历史前序修订筛选错误：%v", revisions)
	}
}

func TestDeploymentInventorySSHIncludesOnlyManagedFacts(t *testing.T) {
	app := domain.Object{"id": "app_a", "projectId": "project_a", "name": "Web"}
	cfg := domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": "old_node", "sourceConfig": domain.Object{"provider": "image", "image": "alpine:3.21"}, "services": []domain.Object{{"serviceName": "web", "slotKey": "api", "serverId": "old_node"}}}
	manifest, _ := encodedDeploymentManifest(buildDeploymentManifest(domain.EmptyState(), app, cfg))
	svc := domain.Object{"runtimeKind": "swarm", "serviceId": "svc1", "serviceName": "web", "version": 33, "owner": "iquops", "applicationId": "app_a", "slotKey": "api", "manifest": manifest, "network": "public", "image": "app:1", "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}, "placement": domain.Object{"Constraints": []string{"node.id==id1"}}, "endpoint": domain.Object{}, "portLabels": domain.Object{"iquops.port.http": "http/8080"}, "mounts": []domain.Object{{"type": "volume", "source": "iquops-app_a-data", "target": "/data"}}}
	row, _ := json.Marshal(svc)
	sentinel := "\n__IQUOPS_OK__"
	client, _, _ := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
		switch {
		case strings.Contains(cmd, "docker info --format"):
			return `{"LocalNodeState":"active","ControlAvailable":true,"NodeID":"id1","Cluster":{"ID":"cluster_a"}}`, 0
		case strings.Contains(cmd, "docker node ls"):
			return `{"nodeId":"id1","serverId":"old_node"}` + sentinel, 0
		case strings.Contains(cmd, "docker node inspect"):
			return "", 1
		case strings.Contains(cmd, "docker service ls"):
			if strings.Contains(cmd, ".Env") || strings.Contains(cmd, "json .Spec}}") {
				return "", 1
			}
			return string(row) + sentinel, 0
		default:
			return "", 1
		}
	})
	report, err := readDeploymentInventory(context.Background(), client)
	if err != nil {
		t.Fatal(err)
	}
	apps := objectSlice(report["applications"])
	if len(apps) != 1 || apps[0]["conflict"] != nil || report["status"] != "complete" || apps[0]["revision"] != manifestContentRevision(manifest) {
		t.Fatalf("盘点未还原项目和发布版本 %v", report)
	}
	actual := objectSlice(apps[0]["services"])[0]
	if actual["nodeId"] != "id1" || actual["serverId"] != "old_node" || len(objectSlice(actual["volumes"])) != 1 {
		t.Fatal("节点或挂载映射丢失")
	}
	if apps[0]["routes"] != nil || report["gatewayInstances"] != nil {
		t.Fatal("部署盘点返回了网关数据")
	}
}
func TestDeploymentInventoryWorkerAndMixedGenerations(t *testing.T) {
	client, _, _ := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
		switch {
		case strings.Contains(cmd, "docker info"):
			return `{"LocalNodeState":"active","NodeID":"worker","ControlAvailable":false}`, 0
		case strings.Contains(cmd, "docker ps --filter"):
			return `{"serviceId":"42","serviceName":"api","image":"test:1","status":"running"}` + "\n__IQUOPS_OK__", 0
		}
		return "", 1
	})
	r, err := readDeploymentInventory(context.Background(), client)
	if err != nil || r["status"] != "manager_required" || len(objectSlice(r["localServices"])) != 1 {
		t.Fatalf("worker 局部事实错误 %v %v", r, err)
	}
	app := domain.Object{"id": "app", "projectId": "project", "name": "demo"}
	cfg := domain.Object{"runtimeKind": "swarm", "services": []domain.Object{}}
	doc := buildDeploymentManifest(domain.EmptyState(), app, cfg)
	doc["claimedServiceVersions"] = domain.Object{"s1": 5, "s2": 7}
	raw, _ := encodedDeploymentManifest(doc)
	rows := []domain.Object{}
	for _, id := range []string{"s1", "s2"} {
		rows = append(rows, domain.Object{"runtimeKind": "swarm", "serviceId": id, "serviceName": id, "applicationId": "app", "owner": "iquops", "slotKey": id, "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}, "version": 7})
	}
	rows[0]["manifest"] = raw
	if app := groupDeployments(rows, nil, "manager")[0]; app["conflict"] != nil {
		t.Fatalf("原子认领的槽位应当属于同一应用 %v", app)
	}
	rows[1]["version"] = 8
	if groupDeployments(rows, nil, "manager")[0]["conflict"] == nil {
		t.Fatal("另一客户端已经改写的槽位未被识别")
	}
}
