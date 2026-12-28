package plugins

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testManifest() Manifest {
	return Manifest{ID: "example-echo", Name: "回声", Version: "1.0.0", ProtocolVersion: 1, Image: "registry.example.com/echo@sha256:" + strings.Repeat("a", 64), Capabilities: []string{"echo"}, EnvironmentRequirements: []EnvironmentRequirement{{Capability: "container.runtime"}, {Capability: "container.orchestration"}}, Permissions: []string{"echo"}, Dependencies: []Dependency{}, ConfigSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`), Actions: []Action{{ID: "echo", Title: "回声", ControlID: "plugin.example-echo.echo", Permission: "echo", InputSchema: json.RawMessage(`{"type":"object","required":["message"],"properties":{"message":{"type":"string","maxLength":20}},"additionalProperties":false}`)}}, Frontend: "ui/index.html", Reversible: true}
}
func packageBytes(t *testing.T, extra string, symlink bool) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	raw, _ := json.Marshal(testManifest())
	for _, item := range []struct {
		name string
		data []byte
	}{{"manifest.json", raw}, {"ui/index.html", []byte("<h1>示例</h1>")}} {
		f, err := w.Create(item.name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = f.Write(item.data)
	}
	if extra != "" {
		h := &zip.FileHeader{Name: extra}
		if symlink {
			h.SetMode(os.ModeSymlink | 0777)
		}
		f, err := w.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = f.Write([]byte("outside"))
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func TestPackageRejectsUnsafeEntries(t *testing.T) {
	for _, tc := range []struct {
		name    string
		symlink bool
	}{{"../escape", false}, {"/absolute", false}, {"ui/../escape", false}, {"ui\\index.js", false}, {"manifest.json", false}, {"ui/linked", true}, {"backend.sh", false}, {"ui/external.js", false}} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := ReadPackage(bytes.NewReader(packageBytes(t, tc.name, tc.symlink))); err == nil {
				t.Fatal("不安全的包被接受")
			}
		})
	}
}
func TestPackageImmutableDigestStorage(t *testing.T) {
	pkg, err := ReadPackage(bytes.NewReader(packageBytes(t, "", false)))
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	if err = StorePackage(root, pkg); err != nil {
		t.Fatal(err)
	}
	saved := filepath.Join(root, pkg.Digest, "ui", "index.html")
	info, err := os.Stat(saved)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("文件权限不正确: %v", err)
	}
	pkg.Files["ui/index.html"] = []byte("modified")
	if err = StorePackage(root, pkg); err != nil {
		t.Fatal(err)
	}
	content, _ := os.ReadFile(saved)
	if string(content) == "modified" {
		t.Fatal("摘要目录被修改")
	}
	pkg.Digest = strings.Repeat("/", 64)
	if err = StorePackage(root, pkg); err == nil {
		t.Fatal("非法摘要被接受")
	}
}
func TestManifestRejectsRemoteSchemaAndUnfixedImage(t *testing.T) {
	m := testManifest()
	m.Image = "registry.example.com/echo:latest"
	if err := m.Validate(false); err == nil {
		t.Fatal("未固定镜像被接受")
	}
	m = testManifest()
	m.ConfigSchema = json.RawMessage(`{"type":"object","$ref":"https://example.com/schema.json"}`)
	if err := m.Validate(false); err == nil {
		t.Fatal("外部 schema 被接受")
	}
	m = testManifest()
	m.Actions[0].Permission = "admin"
	if err := m.Validate(false); err == nil {
		t.Fatal("未声明权限被接受")
	}
	m = testManifest()
	if err := ValidateValue(m.Actions[0].InputSchema, map[string]any{"message": "hello"}); err != nil {
		t.Fatal(err)
	}
	if err := ValidateValue(m.Actions[0].InputSchema, map[string]any{"message": 7}); err == nil {
		t.Fatal("不匹配参数被接受")
	}
}

func TestManifestHomeCardRequiresReadOnlyAction(t *testing.T) {
	m := testManifest()
	m.Permissions = append(m.Permissions, "summary-read")
	m.Actions = append(m.Actions, Action{ID: "status", Title: "状态", ControlID: "plugin.example-echo.status", Permission: "summary-read", ReadOnly: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)})
	m.HomeCards = []HomeCard{{ID: "summary", Title: "摘要", DefaultSize: "medium", Action: "status"}}
	if err := m.Validate(false); err != nil {
		t.Fatal(err)
	}
	m.HomeCards[0].Action = "echo"
	if err := m.Validate(false); err == nil {
		t.Fatal("首页卡片接受了非只读动作")
	}
	m.Actions[1].ReadOnly = false
	if err := m.Validate(false); err == nil {
		t.Fatal("首页卡片接受了未声明为只读的动作")
	}
	m.Actions[1].ReadOnly = true
	m.HomeCards[0].Action = "status"
	m.HomeCards[0].DefaultSize = "wide"
	if err := m.Validate(false); err == nil {
		t.Fatal("首页卡片接受了非法尺寸")
	}
	m.HomeCards[0].DefaultSize = "medium"
	for _, sizes := range [][]string{{}, {"small", "large"}, {"medium", "medium"}, {"medium", "wide"}} {
		m.HomeCards[0].AllowedSizes = sizes
		if err := m.Validate(false); err == nil {
			t.Fatalf("首页卡片接受了无效尺寸列表: %v", sizes)
		}
	}
	m.HomeCards[0].DefaultSize = "large"
	m.HomeCards[0].AllowedSizes = []string{"large"}
	if err := m.Validate(false); err != nil {
		t.Fatal(err)
	}
}
func TestPackageRejectsOversizeUncompressed(t *testing.T) {
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	file, _ := writer.Create("ui/index.html")
	_, _ = file.Write(bytes.Repeat([]byte("x"), MaxPackageBytes+1))
	_ = writer.Close()
	if _, err := ReadPackage(&buffer); err == nil {
		t.Fatal("解压大小限制未生效")
	}
}

func TestHealthChecksAreIntrinsicOnlyForBundledStatus(t *testing.T) {
	for _, m := range Builtins() {
		if err := m.Validate(true); err != nil {
			t.Fatal(m.ID, err)
		}
		for _, action := range m.Actions {
			if m.AllowsAction(action, nil) != (action.ID == "status") {
				t.Fatalf("%s 的动作 %s 权限边界错误", m.ID, action.ID)
			}
		}
		m.Actions[0].ReadOnly = false
		if m.Validate(true) == nil || m.AllowsAction(m.Actions[0], nil) {
			t.Fatalf("%s 接受了未授权的写操作", m.ID)
		}
	}
	m := testManifest()
	m.Actions[0] = Action{ID: "status", Title: "状态", ReadOnly: true, ControlID: "plugin." + m.ID + ".status", InputSchema: m.ConfigSchema}
	if m.Validate(false) == nil || m.AllowsAction(m.Actions[0], nil) {
		t.Fatal("外部动作不能通过同名状态查询绕过授权")
	}
}
