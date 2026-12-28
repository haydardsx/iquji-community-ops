package main

import (
	"context"
	"io"
	"reflect"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestOfflineMigrationRollbackReopensAndRemigratesIdempotently(t *testing.T) {
	ctx := context.Background()
	old, migrated, reverted := fixture(t, legacy)
	original := mustRead(t, old)

	if err := run([]string{"apply", old, migrated}, io.Discard); err != nil {
		t.Fatal(err)
	}
	modify(t, migrated, `UPDATE app_state SET state=json_set(state,'$.pluginChoices.example','disabled','$.pluginInstances[0].permissions',json('[]')) WHERE id='current'`)
	newerCopy := mustRead(t, migrated)
	if err := run([]string{"rollback", old, migrated, reverted}, io.Discard); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(original, mustRead(t, old)) || !reflect.DeepEqual(newerCopy, mustRead(t, migrated)) {
		t.Fatal("回滚不得改写输入副本")
	}

	assertPreservedExternalData := func() {
		t.Helper()
		db, err := openCopy(reverted, "mode=ro&immutable=1")
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		var extra, otherState string
		if err := db.QueryRow("SELECT value FROM extras WHERE id=1").Scan(&extra); err != nil || extra != "preserved" {
			t.Fatalf("回滚输出未保留其他表数据，value=%q，err=%v", extra, err)
		}
		if err := db.QueryRow("SELECT state FROM app_state WHERE id='other'").Scan(&otherState); err != nil || otherState != "{}" {
			t.Fatalf("回滚输出未保留其他状态行，state=%q，err=%v", otherState, err)
		}
	}
	assertPreservedExternalData()

	openAndLoad := func() domain.State {
		t.Helper()
		store, err := sqlite.Open(ctx, reverted, t.TempDir())
		if err != nil {
			t.Fatalf("通过新版 SQLite Store 打开迁移副本：%v", err)
		}
		state, err := store.LoadState(ctx)
		if closeErr := store.Close(); err != nil || closeErr != nil {
			t.Fatalf("读取或关闭迁移副本：load=%v，close=%v", err, closeErr)
		}
		assertRemigratedLegacyApplication(t, state)
		assertPreservedExternalData()
		return state
	}

	firstOpen := openAndLoad()
	secondOpen := openAndLoad()
	if !reflect.DeepEqual(firstOpen, secondOpen) {
		t.Fatal("再次启动后重复执行迁移，状态发生变化")
	}
}

func assertRemigratedLegacyApplication(t *testing.T, state domain.State) {
	t.Helper()
	if len(state.ApplicationAssets) != 1 || state.ApplicationAssets[0]["id"] != "dep" ||
		state.ApplicationAssets[0]["name"] != "示例应用" || state.ApplicationAssets[0]["projectId"] != "project" {
		t.Fatalf("启动迁移未生成正确的唯一应用资产：%#v", state.ApplicationAssets)
	}
	if len(state.Applications) != 1 || state.Applications[0]["id"] != "dep" ||
		state.Applications[0]["parentApplicationId"] != "dep" || state.Applications[0]["deploymentId"] != "dep" ||
		state.Applications[0]["deploymentName"] != "default" {
		t.Fatalf("启动迁移未保留部署身份：%#v", state.Applications)
	}
	if len(state.ApplicationInstances) != 1 || state.ApplicationInstances[0]["id"] != "unit" || state.ApplicationInstances[0]["applicationId"] != "dep" {
		t.Fatalf("启动迁移改写了现有应用实例绑定：%#v", state.ApplicationInstances)
	}
	if state.PluginChoices["example"] != "disabled" || len(state.PluginInstances) != 1 ||
		len(domain.StringSliceFromAny(state.PluginInstances[0]["permissions"])) != 0 {
		t.Fatalf("启动迁移恢复了已撤销的插件选择或权限：choices=%#v，instances=%#v", state.PluginChoices, state.PluginInstances)
	}
}
