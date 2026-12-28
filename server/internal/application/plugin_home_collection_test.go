package application

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type homeActionFunc func(context.Context, PluginExecutionInput) (domain.Object, error)

func (f homeActionFunc) ExecuteReadOnlyPluginAction(ctx context.Context, in PluginExecutionInput) (domain.Object, error) {
	return f(ctx, in)
}
func (f homeActionFunc) Execute(context.Context, PluginExecutionInput) (domain.Object, error) {
	panic("首页不能执行写操作")
}

func homeTestRuntime(t *testing.T, ids ...string) (*Runtime, context.Context) {
	t.Helper()
	r, store, ctx := newTaskTestRuntime(t)
	pkg := pluginTestPackage("1.0.0", []string{"summary-read"})
	m, _ := pluginManifest(pkg)
	m.Actions = []plugins.Action{{ID: "status", Title: "状态", ControlID: "plugin.example-echo.status", Permission: "summary-read", ReadOnly: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)}}
	m.HomeCards = []plugins.HomeCard{{ID: "summary", Title: "示例", DefaultSize: "small", Action: "status"}}
	pkg["manifest"] = pluginObject(m)
	if err := store.UpsertSecretMaterial(ctx, "ref", "测试材料"); err != nil {
		t.Fatal(err)
	}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginPackages = []domain.Object{pkg}
		s.SecretAssets = []domain.Object{{"id": "key", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ref"}}
		for _, id := range ids {
			s.Servers = append(s.Servers, domain.Object{"id": id, "secretAssetIds": []string{"key"}})
			s.PluginInstances = append(s.PluginInstances, domain.Object{"id": id, "serverId": id, "pluginId": m.ID, "packageId": pkg["id"], "status": "running", "permissions": []string{"summary-read"}})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return r, ctx
}

func TestPluginHomeDropsRevokedAndReboundResults(t *testing.T) {
	for name, change := range map[string]func(*domain.State){
		"撤权":   func(s *domain.State) { s.PluginInstances[0]["permissions"] = []string{} },
		"重新绑定": func(s *domain.State) { s.Servers[0]["publicHost"] = "example.org" },
		"停用":   func(s *domain.State) { s.PluginChoices = map[string]string{"example-echo@1.0.0": "disabled"} },
		"停止":   func(s *domain.State) { s.PluginInstances[0]["status"] = "stopped" },
	} {
		t.Run(name, func(t *testing.T) {
			r, ctx := homeTestRuntime(t, "host")
			changed := false
			r.PluginExecutor = homeActionFunc(func(ctx context.Context, in PluginExecutionInput) (domain.Object, error) {
				err := r.Store.MutateState(ctx, func(s *domain.State) error { change(s); return nil })
				changed = err == nil
				return domain.Object{"status": "ready", "summary": "不可再展示", "target": domain.Object{"kind": "workspace"}}, err
			})
			response, err := r.PluginHomeCards(ctx)
			if err != nil || !changed || response["total"] != 0 {
				t.Fatal("未丢弃在途摘要", err, response)
			}
		})
	}
}

func TestPluginHomeSlowInstanceDoesNotBlockOtherSummaries(t *testing.T) {
	r, ctx := homeTestRuntime(t, "slow", "available")
	ready := make(chan struct{})
	r.PluginExecutor = homeActionFunc(func(ctx context.Context, in PluginExecutionInput) (domain.Object, error) {
		if in.Instance["id"] == "slow" {
			select {
			case <-ready:
			case <-ctx.Done():
				t.Error("慢实例阻塞了下一实例的查询")
			}
			<-ctx.Done()
			return domain.Object{"status": "ready", "summary": "超时结果", "target": domain.Object{"kind": "workspace"}}, nil
		}
		close(ready)
		return domain.Object{"status": "ready", "summary": "有效结果", "target": domain.Object{"kind": "workspace"}}, nil
	})
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	cards, err := r.PluginHomeCards(ctx)
	items := objectSlice(cards["items"])
	if err != nil || len(items) != 1 || items[0]["summary"] != "有效结果" || items[0]["status"] != "warning" {
		t.Fatal("慢实例覆盖了有效摘要", err, cards)
	}
}
