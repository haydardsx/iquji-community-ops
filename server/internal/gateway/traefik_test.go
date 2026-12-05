package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestTraefikChallengeAndSlotWeights(t *testing.T) {
	r := testRoute("a", "a", "v1")
	second := r.Targets[0]
	second.ID = "task-2"
	second.Address = "192.0.2.3"
	r.Targets = append(r.Targets, second)
	other := second
	other.ID = "task-3"
	other.SlotKey = "api"
	other.Weight = 50
	r.Targets = append(r.Targets, other)
	s := Snapshot{Routes: map[string]RouteSpec{routeMapKey("a", "a"): r}, Targets: map[string]TargetHealth{}}
	for _, target := range r.Targets {
		s.Targets[healthKey("a", target)] = TargetHealth{Healthy: true}
	}
	data, err := RenderTraefik(s, "http://cert-plugin:9180")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		HTTP struct{ Services, Routers, Middlewares map[string]json.RawMessage }
	}
	if err = json.Unmarshal(data, &doc); err != nil {
		t.Fatal(err)
	}
	var challenge struct {
		Rule        string
		Priority    int
		Middlewares []string
		Service     string
	}
	_ = json.Unmarshal(doc.HTTP.Routers["iquops-acme"], &challenge)
	if challenge.Rule != "PathPrefix(`/.well-known/acme-challenge/`)" || challenge.Priority != 2147482647 || len(challenge.Middlewares) != 0 {
		t.Fatal("challenge 发生了重写或优先级不正确")
	}
	prefix := "iquops-" + marker(routeMapKey("a", "a"))
	var weighted struct {
		Weighted struct {
			Services []struct {
				Name   string
				Weight int
			}
		}
	}
	_ = json.Unmarshal(doc.HTTP.Services[prefix], &weighted)
	if len(weighted.Weighted.Services) != 2 {
		t.Fatal("slot 未聚合")
	}
	weights := map[int]bool{}
	for _, svc := range weighted.Weighted.Services {
		weights[svc.Weight] = true
	}
	if !weights[100] || !weights[50] {
		t.Fatal("扩容改变了 slot 总权重")
	}
	var lb struct {
		LoadBalancer struct{ Servers []struct{ URL string } }
	}
	_ = json.Unmarshal(doc.HTTP.Services[prefix+"-"+marker("web")], &lb)
	if len(lb.LoadBalancer.Servers) != 2 {
		t.Fatal("真实 task 未全部加入")
	}
	s.Targets = map[string]TargetHealth{}
	data, err = RenderTraefik(s, "http://cert-plugin:9180")
	if err != nil {
		t.Fatal(err)
	}
	_ = json.Unmarshal(data, &doc)
	_ = json.Unmarshal(doc.HTTP.Services[prefix], &lb)
	if len(lb.LoadBalancer.Servers) != 0 {
		t.Fatal("不健康目标仍被代理")
	}
}
func TestTraefikFailedVerificationRestoresAndVerifiesPrevious(t *testing.T) {
	dir := t.TempDir()
	calls := []string{}
	d := &TraefikDriver{DynamicDir: dir, ChallengeURL: "http://cert-plugin:9180"}
	d.Verify = func(_ context.Context, s Snapshot) error {
		rev := s.Applications["a"].Revision
		calls = append(calls, rev)
		if rev == "v2" {
			return errors.New("unverified")
		}
		return nil
	}
	s := Snapshot{Applications: map[string]AppliedRevision{"a": {Revision: "v1"}}, Routes: map[string]RouteSpec{}, Targets: map[string]TargetHealth{}}
	if err := d.Apply(context.Background(), s); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "iquops-tinyslb.yml")
	before, _ := os.ReadFile(path)
	s.Applications["a"] = AppliedRevision{Revision: "v2"}
	if err := d.Apply(context.Background(), s); err == nil {
		t.Fatal("未核验配置应拒绝")
	}
	after, _ := os.ReadFile(path)
	if string(before) != string(after) || len(calls) != 3 || calls[2] != "v1" {
		t.Fatal("回滚未恢复及核验旧配置")
	}
}
func TestReservedDriversDoNotClaimImplementation(t *testing.T) {
	for _, name := range []string{"nginx", "caddy"} {
		d := UnsupportedDriver{Name: name}
		if d.Capabilities().Routes || !errors.Is(d.Apply(context.Background(), Snapshot{}), ErrUnsupported) {
			t.Fatal("保留驱动不应声明可用")
		}
	}
	if _, err := (CloudSLBAdapter{}).SyncRoute(context.Background(), RouteSpec{}); !errors.Is(err, ErrUnsupported) {
		t.Fatal(err)
	}
}

func TestSnapshotRevisionIgnoresProbeCounters(t *testing.T) {
	s := Snapshot{Targets: map[string]TargetHealth{"task": {Healthy: true, Successes: 2}}}
	before := snapshotRevision(s)
	s.Targets["task"] = TargetHealth{Healthy: true, Successes: 20}
	if snapshotRevision(s) != before {
		t.Fatal("未改变转发状态的探活计数不得改变配置修订")
	}
	s.Targets["task"] = TargetHealth{Healthy: false, Failures: 3}
	if snapshotRevision(s) == before {
		t.Fatal("摘流必须改变配置修订")
	}
}
