package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
)

// 逐个通过确认队列变更包选择。每步都关闭数据库并使用正常引导入口重开。
func TestBundledChoicesPersistAcrossSQLiteRestart(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	defer func() {
		if store != nil {
			_ = store.Close()
		}
	}()
	packages := builtinPackages()
	for _, pkg := range packages {
		id := stringValue(pkg["id"])
		for _, action := range []string{"disable", "remove", "enable"} {
			task, err := r.ChangePluginPackage(ctx, id, action)
			if err != nil {
				t.Fatal(id, action, err)
			}
			runTemplateExampleTask(t, ctx, r, task, "succeeded")
			if err = store.Close(); err != nil {
				t.Fatal(err)
			}
			store, err = sqlite.Open(ctx, r.Config.DatabasePath, r.Config.RepositoryRoot)
			if err != nil {
				t.Fatal(err)
			}
			r = NewRuntime(r.Config, store)
			s, err := store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			expected := map[string]string{"disable": "disabled", "remove": "removed", "enable": ""}[action]
			if s.PluginChoices[packageChoiceKey(pkg)] != expected || len(s.PluginInstances) != 0 {
				t.Fatal("重启后变更了随包选择或创建了实例", id, action)
			}
			for _, other := range packages {
				active := pluginPackage(s, stringValue(other["id"])) != nil
				if active != (other["id"] != id || action == "enable") {
					t.Fatal("其他插件受到了影响", id, action, other["id"])
				}
			}
			run, err := r.GetOperationRun(ctx, task.ID)
			if err != nil || run["status"] != "succeeded" || run["targetId"] != id {
				t.Fatal("未保留操作记录", err)
			}
			cards, err := r.PluginHomeCards(ctx)
			if err != nil || len(objectSlice(cards["items"])) != 0 {
				t.Fatal("重启或重装自动恢复了卡片", err)
			}
		}
	}
}
