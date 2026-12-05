package application

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestPluginSnapshotAndRestorePropagateFilesystemFailures(t *testing.T) {
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("当前平台没有 POSIX shell，远端脚本由 Linux 验收覆盖")
	}
	root := t.TempDir()
	run := func(command string) error { return exec.Command("sh", "-c", command).Run() }
	if err := run(pluginSnapshotCommand(root)); err == nil {
		t.Fatal("缺少原数据时快照不得成功")
	}
	if err := os.Mkdir(filepath.Join(root, "data"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "data", "state"), []byte("old"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(pluginRestoreCommand(root, "missing")); err == nil {
		t.Fatal("缺少快照时回退不得成功")
	}
	if data, err := os.ReadFile(filepath.Join(root, "data", "state")); err != nil || string(data) != "old" {
		t.Fatal("失败恢复不应移动现有数据", err)
	}
	if err := run(pluginSnapshotCommand(root)); err != nil {
		t.Fatal(err)
	}
	if err := run(pluginSnapshotCommand(root)); err == nil {
		t.Fatal("既有快照不得被静默覆盖")
	}
	if err := os.WriteFile(filepath.Join(root, "data", "state"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(pluginRestoreCommand(root, "candidate")); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(root, "data", "state")); err != nil || string(data) != "old" {
		t.Fatal("回退未恢复旧数据", err)
	}
}
