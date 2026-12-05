package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

const scalingApplication = "app-scaling"

// 测试宿主仅修改本轮明确标记的旧代服务，生产插件不取得该 socket。
type scalingDocker struct{ client *http.Client }

func newScalingDocker() scalingDocker {
	return scalingDocker{&http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", "/var/run/docker.sock")
	}}}}
}

func (d scalingDocker) request(ctx context.Context, method, path string, body []byte, result any) error {
	req, err := http.NewRequestWithContext(ctx, method, "http://docker"+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := d.client.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 8<<20))
	if err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("测试 Docker %s: %d %s", path, response.StatusCode, data)
	}
	if result != nil {
		return json.Unmarshal(data, result)
	}
	return nil
}

type scalingService struct {
	ID      string
	Version struct{ Index uint64 }
	Spec    map[string]json.RawMessage
}

func (d scalingDocker) service(ctx context.Context, id string) (scalingService, int, error) {
	var service scalingService
	if id == "" || (id != os.Getenv("OLD_SERVICE_ID") && id != os.Getenv("NEW_SERVICE_ID")) {
		return service, 0, fmt.Errorf("测试服务身份缺失或越界")
	}
	if err := d.request(ctx, http.MethodGet, "/services/"+url.PathEscape(id), nil, &service); err != nil {
		return service, 0, err
	}
	var labels map[string]string
	var mode struct{ Replicated struct{ Replicas int } }
	if err := json.Unmarshal(service.Spec["Labels"], &labels); err != nil {
		return service, 0, err
	}
	if err := json.Unmarshal(service.Spec["Mode"], &mode); err != nil {
		return service, 0, err
	}
	if service.ID != id || os.Getenv("ACCEPTANCE_NAMESPACE") == "" || labels["iquops.acceptance"] != os.Getenv("ACCEPTANCE_NAMESPACE") || labels["iquops.owner"] != "iquops" || labels["iquops.application-id"] != scalingApplication || labels["iquops.service-slot"] != "web" {
		return service, 0, fmt.Errorf("测试服务归属不匹配")
	}
	return service, mode.Replicated.Replicas, nil
}

func (d scalingDocker) expand(ctx context.Context) error {
	service, replicas, err := d.service(ctx, os.Getenv("OLD_SERVICE_ID"))
	if err != nil {
		return err
	}
	if replicas != 1 {
		return fmt.Errorf("扩容前必须只有一个测试副本")
	}
	// 只替换副本数量，其余原始声明完整保留，避免触发已有 task 重建。
	service.Spec["Mode"] = json.RawMessage(`{"Replicated":{"Replicas":2}}`)
	body, err := json.Marshal(service.Spec)
	if err != nil {
		return err
	}
	return d.request(ctx, http.MethodPost, "/services/"+url.PathEscape(service.ID)+"/update?version="+strconv.FormatUint(service.Version.Index, 10), body, nil)
}

func (d scalingDocker) running(ctx context.Context, id string) (int, error) {
	if _, _, err := d.service(ctx, id); err != nil {
		return 0, err
	}
	filters, _ := json.Marshal(map[string][]string{"service": {id}, "desired-state": {"running"}})
	var tasks []struct {
		ServiceID string
		Status    struct{ State string }
	}
	if err := d.request(ctx, http.MethodGet, "/tasks?filters="+url.QueryEscape(string(filters)), nil, &tasks); err != nil {
		return 0, err
	}
	count := 0
	for _, task := range tasks {
		if task.ServiceID != id {
			return 0, fmt.Errorf("测试 task 归属不匹配")
		}
		if task.Status.State == "running" {
			count++
		}
	}
	return count, nil
}

func scalingConfig() (int, int, error) {
	data, err := os.ReadFile("/data/iquops-tinyslb.yml")
	if err != nil {
		return 0, 0, err
	}
	var config struct {
		HTTP struct {
			Routers  map[string]struct{ Rule, Service string }
			Services map[string]struct {
				Weighted struct {
					Services []struct {
						Name   string
						Weight int
					}
				}
				LoadBalancer struct{ Servers []struct{ URL string } }
			}
		}
	}
	if err = json.Unmarshal(data, &config); err != nil {
		return 0, 0, err
	}
	for _, router := range config.HTTP.Routers {
		if !strings.Contains(router.Rule, "scaling.invalid") {
			continue
		}
		slots := config.HTTP.Services[router.Service].Weighted.Services
		if len(slots) != 1 {
			return 0, 0, fmt.Errorf("缩放路由应保持单个服务槽位")
		}
		return len(config.HTTP.Services[slots[0].Name].LoadBalancer.Servers), slots[0].Weight, nil
	}
	return 0, 0, fmt.Errorf("缩放路由未生成")
}

func scalingTargets(status gateway.Status, generation string) []gateway.BackendTarget {
	var targets []gateway.BackendTarget
	for _, group := range status.RuntimeTargets {
		for _, target := range group {
			if target.Generation == generation {
				targets = append(targets, target)
			}
		}
	}
	return targets
}

func scalingRequest(ctx context.Context) (string, error) {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+os.Getenv("GATEWAY_SERVICE")+"/", nil)
	req.Host = "scaling.invalid"
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("缩放入口返回 %d", res.StatusCode)
	}
	return string(data), err
}

func verifyScaling(ctx context.Context, engine *gateway.TinySLB) error {
	docker := newScalingDocker()
	engine.EnableDockerDiscovery("/var/run/docker.sock")
	initial := map[string]gateway.BackendTarget{}
	for id, generation := range map[string]string{os.Getenv("OLD_SERVICE_ID"): "scale-g1", os.Getenv("NEW_SERVICE_ID"): "scale-g2"} {
		if _, _, err := docker.service(ctx, id); err != nil {
			return err
		}
		filters, _ := json.Marshal(map[string][]string{"service": {id}, "desired-state": {"running"}})
		var tasks []struct {
			ID, ServiceID       string
			Status              struct{ State string }
			NetworksAttachments []struct {
				Network   struct{ ID string }
				Addresses []string
			}
		}
		if err := docker.request(ctx, http.MethodGet, "/tasks?filters="+url.QueryEscape(string(filters)), nil, &tasks); err != nil {
			return err
		}
		for _, task := range tasks {
			if task.ServiceID != id || task.Status.State != "running" {
				continue
			}
			for _, attachment := range task.NetworksAttachments {
				if attachment.Network.ID != os.Getenv("NETWORK_ID") {
					continue
				}
				for _, address := range attachment.Addresses {
					ip, _, err := net.ParseCIDR(address)
					if err == nil {
						initial[id] = gateway.BackendTarget{ID: task.ID, SlotKey: "web", Generation: generation, Address: ip.String(), Port: 8080, Weight: 7, State: "active", Health: gateway.HealthPolicy{Path: "/ready", StatusCodes: []int{200}}}
					}
				}
			}
		}
		if initial[id].ID == "" {
			return fmt.Errorf("测试服务缺少实际 task 地址")
		}
	}
	route := func(revision, serviceID string) gateway.RouteBatch {
		return gateway.RouteBatch{ApplicationID: scalingApplication, Revision: revision, Routes: []gateway.RouteSpec{{ID: "scaling", ApplicationID: scalingApplication, Revision: revision,
			Domains: []gateway.Domain{{Name: "scaling.invalid"}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}},
			Targets: []gateway.BackendTarget{initial[serviceID]},
			Sources: []gateway.BackendSource{{ServiceID: serviceID, SlotKey: "web", Generation: revision, NetworkID: os.Getenv("NETWORK_ID"), Port: 8080, Weight: 7, Replicas: 1, Health: gateway.HealthPolicy{Path: "/ready", StatusCodes: []int{200}}}},
		}}}
	}
	if _, err := engine.SyncRoutes(ctx, route("scale-g1", os.Getenv("OLD_SERVICE_ID"))); err != nil {
		return err
	}
	if count, weight, err := scalingConfig(); err != nil || count != 1 || weight != 7 {
		return fmt.Errorf("扩容前槽位: count=%d weight=%d err=%v", count, weight, err)
	}
	ws, _, err := websocket.Dial(ctx, "ws://"+os.Getenv("GATEWAY_SERVICE")+"/ws", &websocket.DialOptions{Host: "scaling.invalid"})
	if err != nil {
		return err
	}
	defer ws.CloseNow()
	pollCtx, stopPoll := context.WithCancel(ctx)
	var failures atomic.Int64
	pollDone := make(chan struct{})
	go func() {
		defer close(pollDone)
		for pollCtx.Err() == nil {
			body, err := scalingRequest(pollCtx)
			if pollCtx.Err() == nil && (err != nil || (body != "old" && body != "new")) {
				failures.Add(1)
			}
			time.Sleep(40 * time.Millisecond)
		}
	}()
	defer func() { stopPoll(); <-pollDone }()
	if err = docker.expand(ctx); err != nil {
		return err
	}
	unreadyObserved, expanded := false, false
	for ctx.Err() == nil {
		status, tickErr := engine.HealthTick(ctx)
		if tickErr != nil {
			return tickErr
		}
		targets := scalingTargets(status, "scale-g1")
		count, weight, configErr := scalingConfig()
		if configErr != nil || weight != 7 {
			return fmt.Errorf("扩容改变槽位总权重: %d %v", weight, configErr)
		}
		if len(targets) == 2 && count == 1 {
			for _, target := range targets {
				request, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+net.JoinHostPort(target.Address, "8080")+"/ready", nil)
				response, probeErr := http.DefaultClient.Do(request)
				if probeErr == nil {
					unreadyObserved = unreadyObserved || response.StatusCode == http.StatusServiceUnavailable
					response.Body.Close()
				}
			}
		}
		if len(targets) == 2 && count == 2 {
			expanded = true
			break
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
	if !unreadyObserved || !expanded {
		return fmt.Errorf("扩容未证实未就绪隔离与后续加入: isolated=%t expanded=%t", unreadyObserved, expanded)
	}
	shrunk := route("scale-g2", os.Getenv("NEW_SERVICE_ID"))
	shrunk.ExpectedRevision = "scale-g1"
	if _, err = engine.SyncRoutes(ctx, shrunk); err != nil {
		return err
	}
	if body, requestErr := scalingRequest(ctx); requestErr != nil || body != "new" {
		return fmt.Errorf("缩容新请求未切换: %s %v", body, requestErr)
	}
	if count, weight, configErr := scalingConfig(); configErr != nil || count != 1 || weight != 7 {
		return fmt.Errorf("缩容后槽位: count=%d weight=%d err=%v", count, weight, configErr)
	}
	for id, expected := range map[string]int{os.Getenv("OLD_SERVICE_ID"): 2, os.Getenv("NEW_SERVICE_ID"): 1} {
		_, replicas, serviceErr := docker.service(ctx, id)
		running, taskErr := docker.running(ctx, id)
		if serviceErr != nil || taskErr != nil || replicas != expected || running != expected {
			return fmt.Errorf("缩容未保留服务: replicas=%d running=%d want=%d errors=%v %v", replicas, running, expected, serviceErr, taskErr)
		}
	}
	if err = ws.Write(ctx, websocket.MessageText, []byte("scaled")); err != nil {
		return err
	}
	_, data, err := ws.Read(ctx)
	if err != nil || string(data) != "old:scaled" {
		return fmt.Errorf("缩容中断旧代 WebSocket: %s %v", data, err)
	}
	if failures.Load() != 0 {
		return fmt.Errorf("扩缩容入口失败 %d 次", failures.Load())
	}
	return nil
}
