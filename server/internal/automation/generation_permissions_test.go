package automation

import "testing"

func TestGenerationPermissionsAreScopedAndOptIn(t *testing.T) {
	for _, command := range []string{"application_generations", "application_generation_cleanup", "application_generation_recover"} {
		client, err := makeClient("example", "发布维护", []Permission{{command, []string{"app_a"}, ModeGuide}, {command, []string{"app_b"}, ModeDirect}}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if !client.Permits(Call{GuideCommand, map[string]string{"action": command, "target": "app_a"}}) || client.Permits(Call{command, map[string]string{"target": "app_a"}}) || !client.Permits(Call{command, map[string]string{"target": "app_b"}}) || client.Permits(Call{command, map[string]string{"target": "app_c"}}) {
			t.Fatal("代际权限跨模式或越界", command)
		}
		if (Client{Permissions: legacyPermissions()}).Permits(Call{command, map[string]string{"target": "app_b"}}) {
			t.Fatal("升级自动扩大权限")
		}
		client.Permissions = nil
		if client.Permits(Call{command, map[string]string{"target": "app_b"}}) {
			t.Fatal("撤销后仍有权限")
		}
	}
}
