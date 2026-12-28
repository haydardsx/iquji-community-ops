package automation

import "testing"

func TestHomeLayoutControlsSeparateGuideAndDirectAuthorization(t *testing.T) {
	call := Call{Name: "page_control", Args: map[string]string{"target": "home", "field": "resetLayout"}}
	guideOnly := Client{Permissions: []Permission{{Command: "page_control", Targets: []string{"home"}, Mode: ModeGuide}}}
	if guideOnly.Permits(call) {
		t.Fatal("仅引导授权可直接修改首页布局")
	}
	guideCall := Call{Name: GuideCommand, Args: map[string]string{"action": "page_control", "target": "home", "field": "resetLayout"}}
	if !guideOnly.Permits(guideCall) {
		t.Fatal("仅引导授权无法定位首页布局控件")
	}
	directHome := Client{Permissions: []Permission{{Command: "page_control", Targets: []string{"home"}, Mode: ModeDirect}}}
	if !directHome.Permits(call) {
		t.Fatal("首页布局未接受精确直接授权")
	}
	call.Args["target"] = "plugins"
	if directHome.Permits(call) {
		t.Fatal("首页布局直接授权越过了目标页面")
	}
}

func TestShellCommandPaletteControlSeparatesGuideAndDirectAuthorization(t *testing.T) {
	call := Call{Name: "page_control", Args: map[string]string{"target": "shell", "field": "command.open"}}
	guideOnly := Client{Permissions: []Permission{{Command: "page_control", Targets: []string{"shell"}, Mode: ModeGuide}}}
	if guideOnly.Permits(call) {
		t.Fatal("仅引导授权可直接打开命令面板")
	}
	guideCall := Call{Name: GuideCommand, Args: map[string]string{"action": "page_control", "target": "shell", "field": "command.open"}}
	if !guideOnly.Permits(guideCall) {
		t.Fatal("仅引导授权无法定位命令面板入口")
	}
	directShell := Client{Permissions: []Permission{{Command: "page_control", Targets: []string{"shell"}, Mode: ModeDirect}}}
	if !directShell.Permits(call) {
		t.Fatal("命令面板入口未接受精确直接授权")
	}
	call.Args["target"] = "home"
	if directShell.Permits(call) {
		t.Fatal("命令面板直接授权越过了 shell 目标")
	}
}
