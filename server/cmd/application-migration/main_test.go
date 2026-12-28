package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const legacy = `{
 "applications":[{"id":"dep","name":"示例应用","projectId":"project","extra":9007199254740993}],
 "applicationInstances":[{"id":"unit","applicationId":"dep"}],
 "pluginInstances":[{"id":"instance","permissions":[]}],
 "pluginChoices":{},"additional":{"value":9007199254740995}
}`

func fixture(t *testing.T, raw string) (string, string, string) {
	t.Helper()
	dir := t.TempDir()
	old := filepath.Join(dir, "old copy.sqlite")
	db, err := sql.Open("sqlite", old)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, stmt := range []string{
		"PRAGMA journal_mode = WAL",
		"CREATE TABLE app_state(id TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at TEXT)",
		"INSERT INTO app_state VALUES('other','{}','example')",
		"CREATE TABLE extras(id INTEGER PRIMARY KEY, value TEXT)",
		"INSERT INTO extras VALUES(1,'preserved')",
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec("INSERT INTO app_state VALUES('current',?,'example')", raw); err != nil {
		t.Fatal(err)
	}
	return old, filepath.Join(dir, "new.sqlite"), filepath.Join(dir, "reverted.sqlite")
}

func mustRead(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func readCopy(t *testing.T, name string) snapshot {
	t.Helper()
	state, err := readOriginal(name)
	if err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(name); err != nil || runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatal("输出权限错误", err)
	}
	return state
}

func modify(t *testing.T, name, stmt string) {
	t.Helper()
	db, err := sql.Open("sqlite", name)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(stmt); err != nil {
		t.Fatal(err)
	}
}

func TestOfflineMigrationRoundTrip(t *testing.T) {
	old, migrated, reverted := fixture(t, legacy)
	before := mustRead(t, old)
	var report bytes.Buffer
	if err := run([]string{"preview", old}, &report); err != nil {
		t.Fatal(err)
	}
	var preview struct{ Mappings []domain.Object }
	if err := json.Unmarshal(report.Bytes(), &preview); err != nil || len(preview.Mappings) != 1 ||
		preview.Mappings[0]["assetId"] != "dep" || preview.Mappings[0]["deploymentId"] != "dep" ||
		!strings.Contains(report.String(), "unit") || strings.Contains(report.String(), "示例应用") ||
		strings.Contains(report.String(), "extra") || strings.Contains(report.String(), "pluginChoices") {
		t.Fatal("预览应仅包含身份映射与冲突")
	}
	if err := run([]string{"apply", old, migrated}, io.Discard); err != nil {
		t.Fatal(err)
	}
	first := readCopy(t, migrated)
	if len(first.state.ApplicationAssets) != 1 || first.state.Applications[0]["parentApplicationId"] != "dep" ||
		first.state.Applications[0]["extra"] != json.Number("9007199254740993") ||
		!strings.Contains(string(first.raw["additional"]), "9007199254740995") {
		t.Fatal("应用归属或原有额外字段不正确")
	}
	repeat := migrated + ".again"
	if err := run([]string{"apply", migrated, repeat}, io.Discard); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(readCopy(t, repeat).raw, first.raw) {
		t.Fatal("重复迁移不应改动数据")
	}
	modify(t, migrated, `UPDATE app_state SET state=json_set(state,'$.pluginChoices.example','disabled') WHERE id='current'`)
	modify(t, migrated, `UPDATE app_state SET state=json_set(state,'$.pluginInstances[0].permissions',json('[]')) WHERE id='current'`)
	modify(t, migrated, "UPDATE extras SET value='newer'")
	latest := mustRead(t, migrated)
	if err := run([]string{"rollback", old, migrated, reverted}, io.Discard); err != nil {
		t.Fatal(err)
	}
	result := readCopy(t, reverted)
	if _, ok := result.raw["applicationAssets"]; ok ||
		!reflect.DeepEqual(result.state.Applications, readCopyState(t, old).Applications) ||
		result.state.PluginChoices["example"] != "disabled" || len(result.state.ApplicationInstances) != 1 ||
		len(result.state.PluginInstances) != 1 || len(domain.StringSliceFromAny(result.state.PluginInstances[0]["permissions"])) != 0 {
		t.Fatal("未准确还原历史数组或错误还原了权限及实例")
	}
	db, err := openCopy(reverted, "mode=ro&immutable=1")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var extra, other string
	if err := db.QueryRow("SELECT value, state FROM extras, app_state WHERE app_state.id='other'").Scan(&extra, &other); err != nil || extra != "newer" || other != "{}" {
		t.Fatal("其他表及其他状态行必须原样保留", err)
	}
	if !bytes.Equal(before, mustRead(t, old)) || !bytes.Equal(latest, mustRead(t, migrated)) {
		t.Fatal("修改了输入副本")
	}
}

func readCopyState(t *testing.T, name string) domain.State {
	t.Helper()
	copy, err := readOriginal(name)
	if err != nil {
		t.Fatal(err)
	}
	return copy.state
}

func TestOfflineMigrationConflict(t *testing.T) {
	old, migrated, _ := fixture(t, `{"applications":[{"id":"dep","projectId":"first"}],"applicationAssets":[{"id":"dep","projectId":"second"}]}`)
	for _, args := range [][]string{{"preview", old}, {"apply", old, migrated}} {
		var report bytes.Buffer
		if err := run(args, &report); err == nil || err.Error() != "APPLICATION_MIGRATION_CONFLICT" || !strings.Contains(report.String(), `"conflicts":[{`) {
			t.Fatal("跨项目冲突需要报告并阻断迁移", err)
		}
	}
	if _, err := os.Stat(migrated); !os.IsNotExist(err) {
		t.Fatal("产生了冲突副本")
	}
}

func TestOfflineRollbackRefusesDriftAndOutstandingReferences(t *testing.T) {
	for _, tc := range []struct{ name, patch string }{
		{"变更资产", `'$.applicationAssets[0].name','改名'`},
		{"变更部署", `'$.applications[0].deploymentName','改名'`},
		{"新增引用", `'$.assetReferences',json('[{"assetKind":"application","assetId":"dep"}]')`},
		{"保留绑定", `'$.pluginInstances',json('[{"retainedBindings":[{"assetKind":"application","assetId":"dep"}]}]')`},
		{"待确认", `'$.tasks',json('[{"targetKind":"application_asset","targetId":"dep","status":"pending_confirmation"}]')`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			old, migrated, reverted := fixture(t, legacy)
			if err := run([]string{"apply", old, migrated}, io.Discard); err != nil {
				t.Fatal(err)
			}
			modify(t, migrated, "UPDATE app_state SET state=json_set(state,"+tc.patch+") WHERE id='current'")
			if err := run([]string{"rollback", old, migrated, reverted}, io.Discard); err == nil || err.Error() != "APPLICATION_MIGRATION_CHANGED" {
				t.Fatal("未阻断不安全回滚", err)
			}
			if _, err := os.Stat(reverted); !os.IsNotExist(err) {
				t.Fatal("失败后遗留了输出副本")
			}
		})
	}
}

func TestOfflineMigrationRejectsExistingFilesAndSidecars(t *testing.T) {
	old, migrated, _ := fixture(t, legacy)
	if err := run([]string{"apply", old, old}, io.Discard); err == nil {
		t.Fatal("允许覆盖原始文件")
	}
	for _, name := range []string{old, migrated} {
		for _, suffix := range []string{"-wal", "-shm", "-journal"} {
			if err := os.WriteFile(name+suffix, nil, 0600); err != nil {
				t.Fatal(err)
			}
			if err := run([]string{"apply", old, migrated}, io.Discard); err == nil {
				t.Fatal("未拒绝含辅助文件的输入或输出")
			}
			if err := os.Remove(name + suffix); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := os.WriteFile(migrated, []byte("保留"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"apply", old, migrated}, io.Discard); err == nil || string(mustRead(t, migrated)) != "保留" {
		t.Fatal("覆盖了既有文件")
	}
}
