package application

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestMonitoringRebindScriptAtomicConfigAndGuardedRollback(t *testing.T) {
	root := t.TempDir()
	write := func(name, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(root, name), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	read := func(name string) string {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(root, name))
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	write("config.json", `{"serverId":"old","token":"fixture"}`)
	write("iquops-monitoring-agent", "same-binary")
	write("unit", "same-unit")
	write("systemctl", "#!/bin/sh\nprintf '%s\\n' \"$1\" >> \"$agent_dir/operations\"\n")
	if err := os.Chmod(filepath.Join(root, "systemctl"), 0700); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "darwin" {
		for _, name := range []string{"chmod", "chown"} {
			tool, err := exec.LookPath("g" + name)
			if err != nil {
				t.Skip("本机缺少 GNU 文件属性工具")
			}
			if err = os.Symlink(tool, filepath.Join(root, name)); err != nil {
				t.Fatal(err)
			}
		}
	}
	hash := exec.Command("sha256sum", filepath.Join(root, "config.json"), filepath.Join(root, "iquops-monitoring-agent"), filepath.Join(root, "unit"))
	output, err := hash.Output()
	if err != nil {
		t.Fatal(err)
	}
	action := func(name string) error {
		cmd := exec.Command("/bin/sh", "-c", monitoringRebindScript)
		cmd.Env = []string{"PATH=" + root + ":" + os.Getenv("PATH"), "agent_dir=" + root, "unit=" + filepath.Join(root, "unit"), "operation=fixture", "action=" + name, "expected_files=" + strings.TrimSpace(string(output))}
		return cmd.Run()
	}
	if err = action("prepare"); err != nil {
		t.Fatal(err)
	}
	write(".pending-rebind/fixture/new-config", `{"serverId":"new","token":"fixture"}`)
	if err = action("activate"); err != nil {
		t.Fatal(err)
	}
	if read("config.json") != `{"serverId":"new","token":"fixture"}` || read("unit") != "same-unit" || read("iquops-monitoring-agent") != "same-binary" {
		t.Fatal("替换身份时改动了运行文件")
	}
	write("config.json", `{"serverId":"external-change"}`)
	if err = action("rollback"); err == nil {
		t.Fatal("回滚覆盖了非本事务的外部修改")
	}
	write("config.json", `{"serverId":"new","token":"fixture"}`)
	if err = action("rollback"); err != nil {
		t.Fatal(err)
	}
	if read("config.json") != `{"serverId":"old","token":"fixture"}` || strings.Count(read("operations"), "restart") != 2 {
		t.Fatal("原配置或运行状态未恢复")
	}
	write("config.json", `{"serverId":"unknown"}`)
	if err = action("rollback"); err == nil {
		t.Fatal("备份缺失仍误报恢复成功")
	}
}
