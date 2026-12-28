package httpapi

import (
	"net/http"
	"reflect"
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 用旧版混存字段和独立业务记录同时验证投影，避免只在空白安装时满足资产边界。
func seedCoreAssetBoundaryState(s *domain.State) error {
	s.PluginChoices = map[string]string{}
	for _, m := range plugins.Builtins() {
		s.PluginChoices[m.ID] = "removed"
	}
	s.PluginInstances = nil
	s.Projects = []domain.Object{{
		"id": "project", "name": "示例项目", "applicationIds": []string{"blue", "green"},
		"deployments": []string{"blue", "green"}, "deploymentCount": 2,
	}}
	s.ApplicationAssets = []domain.Object{{
		"id": "asset", "name": "示例应用", "projectId": "project", "tags": []string{"示例"},
		"sourceKind": "git", "status": "running", "deployments": []string{"blue", "green"},
		"sourceConfig": domain.Object{"repositoryUrl": "https://code.example.test/app.git"},
	}}
	for _, id := range []string{"blue", "green"} {
		s.Applications = append(s.Applications, domain.Object{
			"id": id, "parentApplicationId": "asset", "projectId": "project", "deploymentName": id,
		})
		s.ApplicationDeploymentConfigs = append(s.ApplicationDeploymentConfigs, domain.Object{"runtimeKind": "swarm",
			"id": "config-" + id, "applicationId": id, "buildServerId": "host", "deploymentManagerServerId": "host",
		})
	}
	s.ApplicationInstances = []domain.Object{{"id": "service", "applicationId": "blue", "serverId": "host"}}

	s.GatewayRoutes = []domain.GatewayRoute{{ID: "route", ServerID: "host", GatewayRouteInput: domain.GatewayRouteInput{ApplicationID: "asset", DomainIDs: []string{"domain"}}}}
	s.Servers = []domain.Object{{
		"id": "host", "name": "示例主机", "publicHost": "192.0.2.1", "secretAssetIds": []string{"key"},
		"projectIds": []string{"project"}, "roles": []string{"build"}, "pluginInstances": []string{"provider"},
		"platformProfile": domain.Object{"architecture": "amd64", "dockerVersion": "test"},
		"health": domain.Object{
			"metrics":      domain.Object{"ssh": true, "docker": true, "traefik": true, "jenkinsImage": "example.invalid/image", "agent": true},
			"pluginProbes": []domain.Object{{"status": "running"}},
		},
	}}
	s.SecretAssets = []domain.Object{{"id": "key", "name": "连接密钥"}}
	s.MonitoringAgents = []domain.Object{{"id": "agent", "serverId": "host"}}
	s.MetricSamples = []domain.Object{{"id": "sample", "serverId": "host", "cpu": 42}}
	s.Domains = []domain.Object{{
		"id": "domain", "name": "app.example.test", "certificateId": "cert", "serverIds": []string{"host"},
		"redirect":        domain.Object{"runtimeKind": "swarm", "targetDomainId": "domain", "gatewayServerId": "host"},
		"redirectRuntime": domain.Object{"status": "applied"},
	}}
	s.Certificates = []domain.Object{{"id": "cert", "domainId": "domain"}}
	return nil
}

func assertAssetFields(t *testing.T, item domain.Object, fields ...string) {
	t.Helper()
	for key := range item {
		if !slices.Contains(fields, key) {
			t.Fatalf("资产响应含额外字段 %s，允许字段为 %v", key, fields)
		}
	}
}

func readCoreAssetViews(t *testing.T, api *testAPI) map[string]domain.Object {
	t.Helper()
	views := map[string]domain.Object{}
	get := func(path string) domain.Object {
		t.Helper()
		response := api.request(t, http.MethodGet, path, nil)
		data := decodeTestJSON[domain.Object](t, response)
		if response.StatusCode != http.StatusOK {
			t.Fatalf("%s 返回 %d", path, response.StatusCode)
		}
		views[path] = data
		return data
	}
	list := func(path string) []domain.Object {
		t.Helper()
		data := get(path)
		assertAssetFields(t, data, "items", "page", "pageSize", "total")
		return domain.ObjectSliceFromAny(data["items"])
	}
	projects := list("/projects")
	for _, project := range projects {
		assertAssetFields(t, project, "id", "name", "description", "tags", "slug", "builtin", "serverIds", "applicationIds", "createdAt", "updatedAt")
	}
	project := domain.FindObject(projects, "project")
	if project["name"] != "示例项目" || !slices.Equal(domain.StringSliceFromAny(project["applicationIds"]), []string{"asset"}) {
		t.Fatal("同一应用的两条部署混入了项目资产列表")
	}
	workspace := get("/projects/project/workspace")
	assertAssetFields(t, workspace, "project", "applications")
	if !reflect.DeepEqual(project, domain.ObjectFromAny(workspace["project"])) {
		t.Fatal("项目工作区与资产列表的项目资料不一致")
	}
	asset := get("/projects/applications/asset")
	assertAssetFields(t, asset, "id", "name", "description", "tags", "slug", "projectId", "createdAt", "updatedAt")
	if asset["id"] != "asset" || asset["name"] != "示例应用" || asset["projectId"] != "project" {
		t.Fatal("应用详情丢失资产身份或归属")
	}
	for _, apps := range [][]domain.Object{domain.ObjectSliceFromAny(workspace["applications"]), list("/projects/project/applications")} {
		if len(apps) != 1 || !reflect.DeepEqual(apps[0], asset) {
			t.Fatal("应用列表或工作区偏离了应用资产详情")
		}
	}
	servers := list("/servers?view=asset")
	host := get("/servers/host/resources")
	if len(servers) != 1 || !reflect.DeepEqual(servers[0], host) || host["id"] != "host" || host["publicHost"] != "192.0.2.1" {
		t.Fatal("服务器资产列表与资料详情不一致")
	}
	assertAssetFields(t, host, "id", "name", "description", "publicHost", "privateHost", "port", "sshUser", "sshHostFingerprint", "connectionState", "connectionProxy", "secretAssetIds", "environment", "labels", "status", "createdAt", "updatedAt", "platformProfile", "health")
	profile := domain.ObjectFromAny(host["platformProfile"])
	assertAssetFields(t, profile, "architecture", "osId", "osVersion", "serviceManager", "packageManager", "detectedAt")
	health := domain.ObjectFromAny(host["health"])
	assertAssetFields(t, health, "metrics")
	metrics := domain.ObjectFromAny(health["metrics"])
	assertAssetFields(t, metrics, "ssh", "checkedAt")
	if metrics["ssh"] != true || profile["architecture"] != "amd64" || !slices.Equal(domain.StringSliceFromAny(host["secretAssetIds"]), []string{"key"}) {
		t.Fatal("服务器资产丢失主机资料、连接状态或密钥绑定")
	}
	domains := list("/secrets/domains?view=asset")
	if len(domains) != 1 || domains[0]["id"] != "domain" || domains[0]["name"] != "app.example.test" {
		t.Fatal("域名资产缺失")
	}
	assertAssetFields(t, domains[0], "id", "name", "parentDomainId", "serverIds", "tags", "description", "createdAt", "updatedAt")
	return views
}

func TestCoreAssetHTTPViewsIgnorePluginBusiness(t *testing.T) {
	api := newTestAPI(t)
	if err := api.store.MutateState(t.Context(), seedCoreAssetBoundaryState); err != nil {
		t.Fatal(err)
	}
	withoutPlugins := readCoreAssetViews(t, api)
	if err := api.store.MutateState(t.Context(), func(s *domain.State) error {
		delete(s.PluginChoices, "iquops-deploy")
		s.PluginInstances = []domain.Object{{
			"id": "provider", "pluginId": "iquops-deploy", "packageId": "iquops-deploy@1.0.0",
			"serverId": "host", "status": "running", "permissions": []string{"deployment-adopt"},
		}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for path, data := range readCoreAssetViews(t, api) {
		if !reflect.DeepEqual(withoutPlugins[path], data) {
			t.Errorf("单独启用部署插件改变了资产响应 %s", path)
		}
	}
}
