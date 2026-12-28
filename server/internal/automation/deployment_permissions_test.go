package automation

import "testing"

func TestFreshServerDiscoveryPermissions(t *testing.T) {
	for _, cmd := range []string{"server_deployments", "server_deployments_refresh", "server_deployment_adopt"} {
		c, err := makeClient("reader", "运维", []Permission{{cmd, []string{"server_a"}, ModeGuide}, {cmd, []string{"server_b"}, ModeDirect}}, nil)
		if err != nil {
			t.Fatal(err)
		}
		guide := Call{GuideCommand, map[string]string{"action": cmd, "target": "server_a"}}
		if !c.Permits(guide) || c.Permits(Call{cmd, map[string]string{"target": "server_a"}}) || !c.Permits(Call{cmd, map[string]string{"target": "server_b"}}) || c.Permits(Call{cmd, map[string]string{"target": "server_c"}}) {
			t.Fatal("部署识别操作授权越界", cmd)
		}
		if (Client{Permissions: legacyPermissions()}).Permits(Call{cmd, map[string]string{"target": "server_b"}}) {
			t.Fatal("升级扩大了已有客户端权限")
		}
	}
}

func TestAdoptionCannotUseAnUnscopedServerPermission(t *testing.T) {
	for _, mode := range []string{ModeGuide, ModeDirect} {
		if _, err := makeClient("reader", "运维", []Permission{{"server_deployment_adopt", []string{}, mode}}, nil); err == nil {
			t.Fatal("接管授权必须指定服务器", mode)
		}
	}
}
