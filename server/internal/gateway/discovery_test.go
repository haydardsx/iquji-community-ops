package gateway

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTaskReplacementRequiresReadinessAndKeepsDeclaration(t *testing.T) {
	e, d := newTestEngine(t)
	ctx := context.Background()
	route := testRoute("a", "a", "v1")
	route.Sources = []BackendSource{{ServiceID: "service-1", NetworkID: "network-1", SlotKey: "web", Generation: "v1", Port: 8080, Weight: 100, Replicas: 1, Health: route.Targets[0].Health}}
	if _, err := e.SyncRoute(ctx, route); err != nil {
		t.Fatal(err)
	}
	replacement := route.Targets[0]
	replacement.ID = "new-task"
	replacement.Address = "192.0.2.8"
	e.discover = func(context.Context, string, BackendSource) ([]BackendTarget, error) {
		return []BackendTarget{replacement}, nil
	}
	e.tick(ctx)
	key := healthKey("a", replacement)
	if d.state.Targets[key].Healthy {
		t.Fatal("新 task 未经连续两次成功即接流")
	}
	e.tick(ctx)
	if !d.state.Targets[key].Healthy {
		t.Fatal("新 task 未接流")
	}
	if e.state.Routes[routeMapKey("a", "a")].Targets[0].ID != "task-1" {
		t.Fatal("发现改变了控制面声明")
	}
	e.discover = func(context.Context, string, BackendSource) ([]BackendTarget, error) {
		return nil, errors.New("offline")
	}
	e.tick(ctx)
	if effectiveTargets(e.state, route)[0].ID != "new-task" {
		t.Fatal("发现离线丢失最后有效目标")
	}
}
func TestDockerDiscoveryChecksServiceOwnershipAndTaskAddresses(t *testing.T) {
	owner := "a"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/services/") {
			_, _ = w.Write([]byte(`{"ID":"service-1","Spec":{"Labels":{"iquops.owner":"iquops","iquops.application-id":"` + owner + `","iquops.service-slot":"web"},"Mode":{"Replicated":{"Replicas":1}},"TaskTemplate":{"Networks":[{"Target":"network-1"}]}}}`))
			return
		}
		if r.URL.Query().Get("filters") == "" {
			t.Error("缺少固定服务过滤")
		}
		_, _ = w.Write([]byte(`[{"ID":"task-1","ServiceID":"service-1","Status":{"State":"running"},"NetworksAttachments":[{"Network":{"ID":"network-1"},"Addresses":["192.0.2.9/24"]}]}]`))
	}))
	defer server.Close()
	client := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
	}}}
	source := BackendSource{ServiceID: "service-1", NetworkID: "network-1", SlotKey: "web", Replicas: 1, Port: 8080, Weight: 100}
	targets, err := discoverDockerTasks(context.Background(), client, "a", source)
	if err != nil || len(targets) != 1 || targets[0].Address != "192.0.2.9" {
		t.Fatalf("task 地址错误: %+v, %v", targets, err)
	}
	owner = "b"
	if _, err = discoverDockerTasks(context.Background(), client, "a", source); err == nil {
		t.Fatal("跨应用 service 被接受")
	}
}

func TestFrozenSourceFindsReplacementBeforeInitialCommit(t *testing.T) {
	e, _ := newTestEngine(t)
	route := testRoute("app", "route", "v1")
	route.Sources = []BackendSource{{ServiceID: "service-1", NetworkID: "network-1", SlotKey: "web", Generation: "v1", Port: 8080, Weight: 100, Replicas: 1, Health: route.Targets[0].Health}}
	replacement := route.Targets[0]
	replacement.ID, replacement.Address = "replacement", "192.0.2.7"
	e.discover = func(context.Context, string, BackendSource) ([]BackendTarget, error) {
		return []BackendTarget{replacement}, nil
	}
	e.probe = func(_ context.Context, target BackendTarget) bool { return target.ID == "replacement" }
	if _, err := e.SyncRoute(context.Background(), route); err != nil {
		t.Fatal(err)
	}
	state, _ := e.Status(context.Background())
	if state.Routes[routeMapKey("app", "route")].Targets[0].ID != route.Targets[0].ID || state.RuntimeTargets[runtimeTargetKey(route)][0].ID != "replacement" {
		t.Fatal("恢复应保留冻结声明并使用已就绪替代task")
	}
}
