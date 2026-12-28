package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestAdapterRegistrationSeparatesExternalAndLegacyImplementations(t *testing.T) {
	for _, manifest := range plugins.Builtins() {
		capability := adapterCapability(manifest, true)
		adapter := registeredAdapter(manifest, true)
		if capability == "" || adapter == nil {
			t.Fatalf("随包处理器没有注册 %s", manifest.ID)
		}
		if manifest.ID == "iquops-cert" && adapter.validateConfig == nil {
			t.Fatal("证书随包处理器没有注册配置校验钩子")
		}
		if registeredAdapter(manifest, false) != nil {
			t.Fatal("外部声明取得了本地执行器")
		}
		legacy := plugins.Manifest{ID: manifest.ID}
		if adapterCapability(legacy, true) != capability || registeredAdapter(legacy, false) != nil {
			t.Fatal("历史目录解析越过来源边界")
		}
		manifest.ID = "example-provider"
		if registeredAdapter(manifest, true) != nil || registeredAdapter(manifest, false) != nil {
			t.Fatal("能力同名不能授予本地执行器")
		}
	}
}

func TestPluginSummaryAndProbeRequireActiveGrant(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	id := legacyCapabilityOwner["gateway"]
	for _, test := range []struct {
		choice            string
		approved, present bool
	}{{"", true, true}, {"", false, false}, {"disabled", true, false}, {"removed", true, false}} {
		if err := store.MutateState(ctx, func(s *domain.State) error {
			s.PluginChoices = map[string]string{id: test.choice}
			s.Servers = []domain.Object{{"id": "host", "name": "示例主机"}}
			s.PluginInstances = []domain.Object{{"id": "test", "pluginId": id, "packageId": id + "@1.0.0", "serverId": "host", "status": "running", "permissions": []string{}, "requiresReauthorization": !test.approved}}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		cards, err := r.PluginHomeCards(ctx)
		if err != nil || (len(objectSlice(cards["items"])) > 0) != test.present {
			t.Fatal("首页忽略了包或授权状态", test, err)
		}
		checks, err := r.managedProbeComponents(ctx, "host")
		if err != nil || checks["traefik"] != test.present {
			t.Fatal("驱动检查忽略了包或授权状态", test, err)
		}
	}
}
