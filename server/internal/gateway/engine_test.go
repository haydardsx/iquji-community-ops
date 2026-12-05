package gateway

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

type recordingDriver struct {
	state           Snapshot
	failRevision    string
	calls           int
	applyBeforeFail bool
}

func (d *recordingDriver) Capabilities() Capabilities {
	return Capabilities{Driver: "test", Routes: true, AtomicBatch: true, Health: true}
}
func (d *recordingDriver) Apply(_ context.Context, s Snapshot) error {
	d.calls++
	for _, r := range s.Applications {
		if r.Revision == d.failRevision {
			if d.applyBeforeFail {
				d.state = copySnapshot(s)
			}
			return errors.New("apply failed")
		}
	}
	d.state = copySnapshot(s)
	return nil
}
func (*recordingDriver) BindCertificate(context.Context, CertificateBinding) (CertificateStatus, error) {
	return CertificateStatus{}, ErrUnsupported
}
func newTestEngine(t *testing.T) (*TinySLB, *recordingDriver) {
	t.Helper()
	d := &recordingDriver{}
	e, err := Open(context.Background(), t.TempDir(), d)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = e.Close() })
	e.interval = time.Millisecond
	e.probe = func(context.Context, BackendTarget) bool { return true }
	return e, d
}
func testRoute(app, id, revision string) RouteSpec {
	return RouteSpec{ApplicationID: app, ID: id, Revision: revision, Domains: []Domain{{Name: id + ".example.com"}}, Rules: []PathRule{{Path: "/", PathHandling: "preserve"}}, Targets: []BackendTarget{{ID: "task-1", SlotKey: "web", Generation: "v1", Address: "192.0.2.2", Port: 8080, Weight: 100, State: "active", Health: HealthPolicy{Path: "/ready", StatusCodes: []int{200}}}}}
}
func TestBatchAtomicityCASAndIsolation(t *testing.T) {
	e, d := newTestEngine(t)
	ctx := context.Background()
	a, b := testRoute("a", "a", "a1"), testRoute("b", "b", "b1")
	if _, err := e.SyncRoute(ctx, a); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SyncRoute(ctx, b); err != nil {
		t.Fatal(err)
	}
	changed := testRoute("a", "a", "a2")
	changed.Targets[0].Address = "192.0.2.9"
	d.failRevision = "batch2"
	d.applyBeforeFail = true
	if _, err := e.SyncRoutes(ctx, RouteBatch{ApplicationID: "a", Revision: "batch2", ExpectedRevision: "a1", Routes: []RouteSpec{changed}}); err == nil {
		t.Fatal("应拒绝失败的驱动配置")
	}
	if e.state.Routes[routeMapKey("a", "a")].Revision != "a1" || d.state.Routes[routeMapKey("a", "a")].Revision != "a1" {
		t.Fatal("失败批次改变了旧代")
	}
	d.failRevision = ""
	if _, err := e.SyncRoutes(ctx, RouteBatch{ApplicationID: "a", Revision: "batch2", ExpectedRevision: "a1", Routes: []RouteSpec{changed}}); err != nil {
		t.Fatal(err)
	}
	if e.state.Routes[routeMapKey("b", "b")].Revision != "b1" {
		t.Fatal("切流改变了其他应用")
	}
	if _, err := e.RemoveRoute(ctx, RouteKey{ApplicationID: "a", ID: "a"}, "a1"); err == nil {
		t.Fatal("过期删除应冲突")
	}
	if _, err := e.RemoveRoute(ctx, RouteKey{ApplicationID: "a", ID: "a"}, "a2"); err != nil {
		t.Fatal(err)
	}
	if len(e.state.Targets) != 1 {
		t.Fatal("删除没有回收健康记录")
	}
}
func TestIdempotencyDoesNotWaitForUnhealthyBackend(t *testing.T) {
	e, _ := newTestEngine(t)
	route := testRoute("a", "a", "v1")
	ctx := context.Background()
	if _, err := e.SyncRoute(ctx, route); err != nil {
		t.Fatal(err)
	}
	e.probe = func(context.Context, BackendTarget) bool { t.Fatal("重试不应重新探活"); return false }
	if _, err := e.SyncRoute(ctx, route); err != nil {
		t.Fatal(err)
	}
	route.Targets[0].Address = "192.0.2.9"
	if _, err := e.SyncRoute(ctx, route); err == nil || err.Error() != "GATEWAY_REVISION_REUSED" {
		t.Fatalf("修订复用未拒绝: %v", err)
	}
}
func TestRestartRestoresCommittedSnapshotAndRejectsSecondOwner(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	d := &recordingDriver{}
	e, err := Open(ctx, dir, d)
	if err != nil {
		t.Fatal(err)
	}
	e.interval = time.Millisecond
	e.probe = func(context.Context, BackendTarget) bool { return true }
	if _, err = e.SyncRoute(ctx, testRoute("a", "a", "v1")); err != nil {
		t.Fatal(err)
	}
	if _, err = Open(ctx, dir, &recordingDriver{}); err == nil {
		t.Fatal("第二个协调器必须拒绝")
	}
	if err = os.WriteFile(filepath.Join(dir, "pending.json"), []byte(`{"unsafe":true}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err = e.Close(); err != nil {
		t.Fatal(err)
	}
	recovered, err := Open(ctx, dir, d)
	if err != nil {
		t.Fatal(err)
	}
	defer recovered.Close()
	if recovered.state.Routes[routeMapKey("a", "a")].Revision != "v1" {
		t.Fatal("恢复没有保留提交修订")
	}
	if _, err = os.Stat(filepath.Join(dir, "pending.json")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("事务意图未清理")
	}
}
func TestStateWriteFailureRollsBackDriver(t *testing.T) {
	e, d := newTestEngine(t)
	ctx := context.Background()
	r := testRoute("a", "a", "v1")
	if _, err := e.SyncRoute(ctx, r); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(e.directory, "state.json")
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	r.ExpectedRevision = "v1"
	r.Revision = "v2"
	if _, err := e.SyncRoute(ctx, r); err == nil {
		t.Fatal("持久化失败必须失败")
	}
	if e.state.Routes[routeMapKey("a", "a")].Revision != "v1" || d.state.Routes[routeMapKey("a", "a")].Revision != "v1" {
		t.Fatal("持久化失败未回切")
	}
}
func TestRouteOwnershipAndCollisionResistance(t *testing.T) {
	if routeMapKey("a/b", "c") == routeMapKey("a", "b/c") {
		t.Fatal("归属键冲突")
	}
	e, _ := newTestEngine(t)
	ctx := context.Background()
	r := testRoute("a", "a", "v1")
	if _, err := e.SyncRoute(ctx, r); err != nil {
		t.Fatal(err)
	}
	r.ApplicationID = "b"
	if _, err := e.SyncRoute(ctx, r); err == nil || err.Error() != "GATEWAY_ROUTE_CONFLICT" {
		t.Fatalf("重复路由未拒绝: %v", err)
	}
}
