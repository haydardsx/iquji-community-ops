package platform

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestMigrationCopiesCommittedWALAndPreservesState(t *testing.T) {
	homeDir := t.TempDir()
	t.Setenv("HOME", homeDir)
	t.Setenv("USERPROFILE", homeDir)
	t.Setenv("IQUOPS_STATE_DIR", "")
	target, err := StateDirectory()
	if err != nil || target != filepath.Join(homeDir, ".iquji-ops") {
		t.Fatalf("用户目录 %q: %v", target, err)
	}
	source := t.TempDir()
	writer, err := sql.Open("sqlite", filepath.Join(source, "state.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	if _, err = writer.Exec("PRAGMA journal_mode=WAL; CREATE TABLE example (name TEXT); INSERT INTO example VALUES ('example')"); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"network/proxy-v1.json", "uploads/asset-1", "automation-clients.json", "automation.port"} {
		path := filepath.Join(source, name)
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ends := make(chan error, 2)
	for range 2 {
		go func() { ends <- prepareUserDirectory(t.Context(), target, []string{source}) }()
	}
	for range 2 {
		if err := <-ends; err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"network/proxy-v1.json", "uploads/asset-1", "automation-clients.json"} {
		actual, err := os.ReadFile(filepath.Join(target, name))
		if err != nil || string(actual) != name {
			t.Fatalf("%s: %v", name, err)
		}
	}
	for _, name := range []string{"automation.port", "worker.lock"} {
		if _, err := os.Stat(filepath.Join(target, name)); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("复制了运行时文件 %s", name)
		}
	}
	copied, err := sql.Open("sqlite", filepath.Join(target, "state.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer copied.Close()
	var name string
	if err = copied.QueryRow("SELECT name FROM example").Scan(&name); err != nil || name != "example" {
		t.Fatalf("丢失 WAL 中的记录：%v", err)
	}
	if _, err = writer.Exec("DELETE FROM example"); err != nil {
		t.Fatal(err)
	}
	if err = prepareUserDirectory(t.Context(), target, []string{source}); err != nil {
		t.Fatal(err)
	}
	if err = copied.QueryRow("SELECT name FROM example").Scan(&name); err != nil {
		t.Fatal("重复启动覆盖了新库", err)
	}
	t.Setenv("IQUOPS_STATE_DIR", source)
	if dir, err := MCPStateDirectory(); err != nil || dir != target {
		t.Fatalf("旧 MCP 配置路径 %q: %v", dir, err)
	}
	unrelated := t.TempDir()
	t.Setenv("IQUOPS_STATE_DIR", unrelated)
	if dir, err := MCPStateDirectory(); err != nil || dir != unrelated {
		t.Fatalf("自定义 MCP 配置路径 %q: %v", dir, err)
	}
}

func TestMigrationFailureLeavesBothDirectoriesIntact(t *testing.T) {
	source, target := t.TempDir(), filepath.Join(t.TempDir(), ".iquji-ops")
	path := filepath.Join(source, "state.sqlite")
	if err := os.WriteFile(path, []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := prepareUserDirectory(context.Background(), target, []string{source}); err == nil {
		t.Fatal("损坏库不能发布")
	}
	if _, err := os.Stat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("失败迁移发布了目标")
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "invalid" {
		t.Fatal("旧库改变")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(target, 0700); err != nil {
		t.Fatal(err)
	}
	keep := filepath.Join(target, "preferences")
	if err := os.WriteFile(keep, []byte("kept"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := prepareUserDirectory(t.Context(), target, []string{source}); err == nil {
		t.Fatal("覆盖了不完整的目标")
	}
	if b, err := os.ReadFile(keep); err != nil || string(b) != "kept" {
		t.Fatal("原文件丢失")
	}
}

func TestMigrationRespectsActiveWorker(t *testing.T) {
	source, target := t.TempDir(), filepath.Join(t.TempDir(), ".iquji-ops")
	release, err := AcquireWorkerLock(source)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if err = prepareUserDirectory(t.Context(), target, []string{source}); err == nil {
		t.Fatal("不能迁移正在使用的目录")
	}
	if _, err = os.Stat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("生成了空的目标目录")
	}
}

func TestIndependentStateDirectoriesRequireSelection(t *testing.T) {
	current, old := t.TempDir(), t.TempDir()
	for _, dir := range []string{current, old} {
		if err := os.WriteFile(filepath.Join(dir, "state.sqlite"), []byte(dir), 0600); err != nil {
			t.Fatal(err)
		}
	}
	err := prepareUserDirectory(t.Context(), current, []string{old})
	var conflict *StateDirectoryConflict
	if !errors.As(err, &conflict) || len(conflict.Directories) != 2 || conflict.Directories[0] != current || conflict.Directories[1] != old {
		t.Fatalf("没有返回可选的数据目录：%v", err)
	}
	for _, dir := range conflict.Directories {
		b, err := os.ReadFile(filepath.Join(dir, "state.sqlite"))
		if err != nil || string(b) != dir {
			t.Fatalf("冲突后数据发生变化：%v", err)
		}
	}
}
