package gateway

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"
)

func TestHealthThresholdsAndRecovery(t *testing.T) {
	s := observe(TargetHealth{}, true)
	if s.Healthy {
		t.Fatal("首次成功不可接流")
	}
	s = observe(s, true)
	if !s.Healthy {
		t.Fatal("两次成功应接流")
	}
	s = observe(s, false)
	s = observe(s, false)
	if !s.Healthy {
		t.Fatal("不足三次失败不可摘流")
	}
	s = observe(s, false)
	if s.Healthy {
		t.Fatal("三次失败必须摘流")
	}
	s = observe(s, true)
	if s.Healthy {
		t.Fatal("恢复需要连续两次成功")
	}
	s = observe(s, true)
	if !s.Healthy {
		t.Fatal("两次成功未恢复")
	}
}
func TestProbeHonorsExplicitStatusWithoutRedirects(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ready" {
			w.WriteHeader(204)
		} else {
			http.Redirect(w, r, "/ready", 302)
		}
	}))
	defer srv.Close()
	host, port, _ := net.SplitHostPort(srv.Listener.Addr().String())
	p, _ := strconv.Atoi(port)
	target := BackendTarget{Address: host, Port: p, Health: HealthPolicy{Path: "/ready", StatusCodes: []int{204}}}
	if !probeHTTP(context.Background(), target) {
		t.Fatal("显式就绪状态未识别")
	}
	target.Health.Path = "/redirect"
	if probeHTTP(context.Background(), target) {
		t.Fatal("探活不应跟随重定向")
	}
}
func TestHealthTickRemovesFailedTargetsAndRecovers(t *testing.T) {
	e, d := newTestEngine(t)
	ctx := context.Background()
	route := testRoute("a", "a", "v1")
	if _, err := e.SyncRoute(ctx, route); err != nil {
		t.Fatal(err)
	}
	e.probe = func(context.Context, BackendTarget) bool { return false }
	e.tick(ctx)
	e.tick(ctx)
	key := healthKey("a", route.Targets[0])
	if !d.state.Targets[key].Healthy {
		t.Fatal("提前摘流")
	}
	e.tick(ctx)
	if d.state.Targets[key].Healthy {
		t.Fatal("失败目标仍然接流")
	}
	e.probe = func(context.Context, BackendTarget) bool { return true }
	e.tick(ctx)
	e.tick(ctx)
	if !d.state.Targets[key].Healthy {
		t.Fatal("恢复目标未加入")
	}
}

func TestHealthProbesRunConcurrentlyWithBoundedWorkers(t *testing.T) {
	e, _ := newTestEngine(t)
	var active, peak atomic.Int32
	started := make(chan struct{}, 64)
	release := make(chan struct{})
	e.probe = func(ctx context.Context, target BackendTarget) bool {
		current := active.Add(1)
		for previous := peak.Load(); current > previous; previous = peak.Load() {
			if peak.CompareAndSwap(previous, current) {
				break
			}
		}
		started <- struct{}{}
		select {
		case <-release:
		case <-ctx.Done():
		}
		active.Add(-1)
		return true
	}
	targets := map[string]BackendTarget{}
	for i := 0; i < 64; i++ {
		targets[strconv.Itoa(i)] = BackendTarget{ID: strconv.Itoa(i)}
	}
	done := make(chan map[string]bool, 1)
	go func() { done <- e.probeTargets(context.Background(), targets) }()
	for i := 0; i < 32; i++ {
		select {
		case <-started:
		case <-time.After(time.Second):
			close(release)
			t.Fatal("探活被串行阻塞")
		}
	}
	close(release)
	if results := <-done; len(results) != 64 || peak.Load() > 32 {
		t.Fatal("探活丢失目标或超出并发上限")
	}
}

func TestGatewayHealthTickKeepsOneProbePerInterval(t *testing.T) {
	e, _ := newTestEngine(t)
	if _, err := e.SyncRoute(context.Background(), testRoute("app", "route", "v1")); err != nil {
		t.Fatal(err)
	}
	var probes atomic.Int32
	e.interval = time.Hour
	e.probe = func(context.Context, BackendTarget) bool { probes.Add(1); return false }
	for i := 0; i < 3; i++ {
		if _, err := e.HealthTick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if probes.Load() != 1 {
		t.Fatal("同一网关节拍重复累计了探活失败")
	}
}

func TestGatewayRunRemovesFailedTargetsWithoutExternalHealthPlugin(t *testing.T) {
	e, _ := newTestEngine(t)
	route := testRoute("app", "route", "v1")
	if _, err := e.SyncRoute(context.Background(), route); err != nil {
		t.Fatal(err)
	}
	e.interval = 5 * time.Millisecond
	e.probe = func(context.Context, BackendTarget) bool { return false }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { e.Run(ctx); close(done) }()
	ticker := time.NewTicker(time.Millisecond)
	defer ticker.Stop()
	deadline := time.After(time.Second)
	for {
		status, err := e.Status(context.Background())
		if err == nil && !status.Targets[healthKey("app", route.Targets[0])].Healthy {
			break
		}
		select {
		case <-ticker.C:
		case <-deadline:
			cancel()
			<-done
			t.Fatal("没有外部健康插件时网关未自主摘除失败目标")
		}
	}
	cancel()
	<-done
}
