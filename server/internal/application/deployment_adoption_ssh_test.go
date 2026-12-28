package application

import (
	"context"
	"encoding/json"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 走真实连接、持久化、确认及 Worker 路径。临时 SSH 端只接受读命令，拒绝跨插件查询。
func TestDeploymentConnectionPreviewCancelAndSingleAdoptionSSH(t *testing.T) {
	r, _, ctx := newTaskTestRuntime(t)
	var reads, other atomic.Int32
	var fail atomic.Bool
	var rows []string
	for _, id := range []string{"blue", "green"} {
		app := domain.Object{"id": id, "projectId": "project_demo", "name": "示例网站", "deploymentName": id, "parentApplicationId": "asset_site"}
		cfg := domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": "manager", "sourceConfig": domain.Object{"provider": "image", "image": "example/site:1"}, "services": []domain.Object{{"serviceName": id, "slotKey": "api", "serverId": "manager"}}}
		raw, err := encodedDeploymentManifest(buildDeploymentManifest(domain.EmptyState(), app, cfg))
		if err != nil {
			t.Fatal(err)
		}
		data, _ := json.Marshal(domain.Object{"runtimeKind": "swarm", "serviceId": id + "_service", "serviceName": id, "version": 12, "owner": "iquops", "applicationId": id, "slotKey": "api", "manifest": raw, "image": "example/site:1", "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}})
		rows = append(rows, string(data))
	}
	_, server, key := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
		reads.Add(1)
		switch {
		case strings.Contains(cmd, "docker info --format"):
			return `{"LocalNodeState":"active","ControlAvailable":true,"NodeID":"local","Cluster":{"ID":"cluster_example"}}`, 0
		case strings.Contains(cmd, "docker node ls"):
			return `{"nodeId":"local","serverId":"manager"}` + "\n__IQUOPS_OK__", 0
		case strings.Contains(cmd, "docker node inspect"):
			return "", 1
		case strings.Contains(cmd, "docker service ls"):
			if fail.Load() {
				return "", 1
			}
			return strings.Join(rows, "\n") + "\n__IQUOPS_OK__", 0
		default:
			other.Add(1)
			return "", 1
		}
	})
	id := setupAdoptionSSH(t, ctx, r, server, key)
	assertClean := func() {
		t.Helper()
		s := readState(t, ctx, r)
		if findObject(s.Projects, "project_demo") != nil || len(s.Applications)+len(s.ApplicationAssets)+len(s.ApplicationDeploymentConfigs)+len(s.Domains)+len(s.GatewayRoutes)+len(s.Certificates) != 0 || len(s.PluginInstances) != 1 || other.Load() != 0 {
			t.Fatal("连接、扫描或取消写入了业务记录或访问了未授权的远端功能")
		}
	}
	assertClean()
	if reads.Load() != 0 {
		t.Fatal("指纹确认或密钥绑定触发了远端命令")
	}
	fail.Store(true)
	if _, err := r.RefreshDeploymentDiscovery(ctx, id); err == nil {
		t.Fatal("读取不完整却显示了完整预览")
	}
	fail.Store(false)
	assertClean()
	preview, err := r.RefreshDeploymentDiscovery(ctx, id)
	if err != nil || len(objectSlice(preview["applications"])) != 2 {
		t.Fatal("完整预览失败", err)
	}
	assertClean()
	item := objectSlice(preview["applications"])[0]
	input := AdoptDeploymentInput{PreviewID: stringValue(preview["previewId"]), ApplicationID: "blue", ProjectID: "project_demo", ProjectName: "project_demo", ApplicationName: "示例网站", Revision: stringValue(item["revision"])}
	ticket, err := r.CreateDeploymentAdoption(ctx, id, input)
	if err != nil || ticket.Status != "pending_confirmation" {
		t.Fatal("接管没有等待确认", err, ticket.Status)
	}
	if _, err = r.CancelTask(ctx, ticket.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = r.ConfirmTask(ctx, ticket.ID); err == nil {
		t.Fatal("取消后仍能确认")
	}
	assertClean()
	ticket, err = r.CreateDeploymentAdoption(ctx, id, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.ConfirmTask(ctx, ticket.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = r.RunWorkerOnce(ctx); err != nil {
		t.Fatal(err)
	}
	s := readState(t, ctx, r)
	task := findTask(s.Tasks, ticket.ID)
	if task.Status != "succeeded" || other.Load() != 0 || len(s.Applications) != 1 || s.Applications[0]["id"] != "blue" || len(s.ApplicationAssets) != 1 || s.ApplicationAssets[0]["id"] != "asset_site" || len(s.ApplicationDeploymentConfigs) != 1 || len(s.PluginInstances) != 1 || len(s.Domains)+len(s.GatewayRoutes)+len(s.Certificates) != 0 {
		t.Fatal("未按部署身份精确接管", task.Status, other.Load())
	}
	if _, err := r.CreateDeploymentAdoption(ctx, id, input); err == nil {
		t.Fatal("已完成预览被再次接管")
	}
}

// 在本机 SSH 替身中模拟旧服务归属标签。只有通过版本校验的单次写入会改变后续盘点。
func TestLegacyClaimSSHReadback(t *testing.T) {
	for _, scenario := range []string{"verified", "changed", "unavailable"} {
		t.Run(scenario, func(t *testing.T) {
			r, _, ctx := newTaskTestRuntime(t)
			var writes atomic.Int32
			var label atomic.Value
			label.Store("")
			_, server, key := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
				switch {
				case strings.Contains(cmd, "docker info --format"):
					return `{"LocalNodeState":"active","ControlAvailable":true,"NodeID":"local","Cluster":{"ID":"cluster_example"}}`, 0
				case strings.Contains(cmd, "docker node ls"):
					return `{"nodeId":"local","serverId":"manager"}` + "\n__IQUOPS_OK__", 0
				case strings.Contains(cmd, "docker service ls"):
					current := label.Load().(string)
					if current != "" && scenario == "unavailable" {
						return "", 1
					}
					var rows []string
					for _, slot := range []string{"api", "web"} {
						row := domain.Object{"runtimeKind": "swarm", "serviceId": slot, "serviceName": slot, "version": 9, "owner": "iquops", "applicationId": "legacy", "slotKey": slot, "image": "example/site:1", "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}}
						if current != "" && slot == "api" {
							row["version"], row["manifest"] = 10, current
						}
						if current != "" && scenario == "changed" && slot == "web" {
							row["version"] = 11
						}
						data, _ := json.Marshal(row)
						rows = append(rows, string(data))
					}
					return strings.Join(rows, "\n") + "\n__IQUOPS_OK__", 0
				case strings.Contains(cmd, "/services/api/update?version=9"):
					_, body, ok := strings.Cut(cmd, shellQuote(deploymentLabel)+" '")
					raw, _, end := strings.Cut(body, "' | curl ")
					if !ok || !end || !json.Valid([]byte(raw)) || writes.Add(1) != 1 {
						return "", 1
					}
					label.Store(raw)
					return "", 0
				default:
					return "", 1
				}
			})
			id := setupAdoptionSSH(t, ctx, r, server, key)
			preview, err := r.RefreshDeploymentDiscovery(ctx, id)
			if err != nil || len(objectSlice(preview["applications"])) != 1 || writes.Load() != 0 {
				t.Fatal("旧部署预览异常", err)
			}
			item := objectSlice(preview["applications"])[0]
			input := AdoptDeploymentInput{PreviewID: stringValue(preview["previewId"]), ApplicationID: "legacy", ProjectID: "project_legacy", ProjectName: "示例项目", ApplicationName: "旧部署", Revision: stringValue(item["revision"])}
			ticket, err := r.CreateDeploymentAdoption(ctx, id, input)
			if err != nil || writes.Load() != 0 {
				t.Fatal("确认前改写了服务或创建失败", err)
			}
			if _, err := r.ConfirmTask(ctx, ticket.ID); err != nil {
				t.Fatal(err)
			}
			if _, err := r.RunWorkerOnce(ctx); err != nil {
				t.Fatal(err)
			}
			s := readState(t, ctx, r)
			task := findTask(s.Tasks, ticket.ID)
			if writes.Load() != 1 {
				t.Fatal("未按选中服务版本单次补写", task.Status)
			}
			if scenario != "verified" {
				if task.Status != "failed" || findObject(s.Projects, input.ProjectID) != nil || len(s.Applications)+len(s.ApplicationAssets)+len(s.ApplicationDeploymentConfigs) != 0 {
					t.Fatal("回读未核验仍提交业务资产", task.Status)
				}
				return
			}
			if task.Status != "succeeded" || len(s.Applications) != 1 || len(s.ApplicationAssets) != 1 || len(s.ApplicationDeploymentConfigs) != 1 || len(objectStringSlice(s.Applications[0]["discoveryMissingBindings"])) != 2 {
				t.Fatal("补写后回读失败或丢失待绑定项", task.Status)
			}
			next, err := r.RefreshDeploymentDiscovery(ctx, id)
			if err != nil || len(objectSlice(next["applications"])) != 1 || objectSlice(next["applications"])[0]["importState"] != "managed" || writes.Load() != 1 {
				t.Fatal("重复盘点未保留已接管状态", err)
			}
		})
	}
}

func setupAdoptionSSH(t *testing.T, ctx context.Context, r *Runtime, server domain.Object, key string) string {
	t.Helper()
	secret := seedSecretAsset(t, ctx, r, domain.Object{"name": "临时主机密钥", "assetType": "ssh_key", "secretValue": key})
	id := stringValue(server["id"])
	if err := r.Store.MutateState(ctx, func(s *domain.State) error {
		s.Servers = []domain.Object{server}
		s.PluginInstances = []domain.Object{{"id": "deploy", "serverId": id, "pluginId": "iquops-deploy", "status": "running", "packageId": "iquops-deploy@1.0.0", "permissions": []string{"deployment-adopt"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	trust, err := r.CheckServerConnection(ctx, id, nil)
	if err != nil {
		t.Fatal(err)
	}
	fingerprint := stringValue(trust["fingerprint"])
	if _, err = r.CheckServerConnection(ctx, id, &fingerprint); err != nil {
		t.Fatal(err)
	}
	if _, err = r.UpdateServerSecretAssets(ctx, id, []string{stringValue(secret["id"])}); err != nil {
		t.Fatal(err)
	}
	return id
}
