package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"sync"
	"time"
)

func probeHTTP(ctx context.Context, t BackendTarget) bool {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if t.Health.Protocol == "tcp" {
		conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", net.JoinHostPort(t.Address, itoa(t.Port)))
		if err != nil {
			return false
		}
		_ = conn.Close()
		return true
	}
	u := url.URL{Scheme: "http", Host: net.JoinHostPort(t.Address, itoa(t.Port)), Path: t.Health.Path}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return false
	}
	client := http.Client{Timeout: 2 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}}
	response, err := client.Do(req)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	for _, code := range t.Health.StatusCodes {
		if response.StatusCode == code {
			return true
		}
	}
	return false
}
func observe(previous TargetHealth, ok bool) TargetHealth {
	previous.ObservedAt = time.Now().UTC()
	if ok {
		previous.Successes++
		previous.Failures = 0
		if previous.Successes >= 2 {
			previous.Healthy = true
		}
	} else {
		previous.Failures++
		previous.Successes = 0
		if previous.Failures >= 3 {
			previous.Healthy = false
		}
	}
	return previous
}
func (e *TinySLB) waitReady(ctx context.Context, routes []RouteSpec) (map[string]TargetHealth, map[string][]BackendTarget, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	result := map[string]TargetHealth{}
	for {
		ready := true
		targets := map[string]BackendTarget{}
		runtime := map[string][]BackendTarget{}
		for _, route := range routes {
			resolved := route.Targets
			if len(route.Sources) > 0 && e.discover != nil {
				resolved = []BackendTarget{}
				for _, source := range route.Sources {
					found, err := e.discover(ctx, route.ApplicationID, source)
					if err != nil || len(found) < source.Replicas {
						ready = false
						continue
					}
					resolved = append(resolved, found...)
				}
				sort.Slice(resolved, func(i, j int) bool { return resolved[i].ID < resolved[j].ID })
				runtime[runtimeTargetKey(route)] = resolved
			}
			for _, target := range resolved {
				if target.State == "active" && target.Weight > 0 {
					targets[healthKey(route.ApplicationID, target)] = target
				}
			}
		}
		for key, healthy := range e.probeTargets(ctx, targets) {
			result[key] = observe(result[key], healthy)
			ready = ready && result[key].Healthy
		}
		if ready {
			return result, runtime, nil
		}
		select {
		case <-ctx.Done():
			return nil, nil, errors.New("GATEWAY_TARGET_NOT_READY")
		case <-time.After(e.interval):
		}
	}
}

// Run 持续更新当前声明中的目标，离线控制面不影响该循环。
func (e *TinySLB) Run(ctx context.Context) {
	ticker := time.NewTicker(e.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_, _ = e.HealthTick(ctx)
		}
	}
}
func (e *TinySLB) tick(ctx context.Context) {
	e.mu.Lock()
	before := copySnapshot(e.state)
	e.mu.Unlock()
	discovered := e.discoverTargets(ctx, before)
	probeState := copySnapshot(before)
	if probeState.RuntimeTargets == nil {
		probeState.RuntimeTargets = map[string][]BackendTarget{}
	}
	for k, v := range discovered {
		probeState.RuntimeTargets[k] = v
	}
	targets := map[string]BackendTarget{}
	for _, s := range before.Routes {
		for _, t := range effectiveTargets(probeState, s) {
			if t.State != "active" || t.Weight == 0 {
				continue
			}
			key := healthKey(s.ApplicationID, t)
			targets[key] = t
		}
	}
	updates := map[string]TargetHealth{}
	for key, healthy := range e.probeTargets(ctx, targets) {
		updates[key] = observe(before.Targets[key], healthy)
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	next := copySnapshot(e.state)
	changed := false
	if next.RuntimeTargets == nil {
		next.RuntimeTargets = map[string][]BackendTarget{}
	}
	for _, s := range next.Routes {
		key := runtimeTargetKey(s)
		if targets, ok := discovered[key]; ok && equalRoute(before.Routes[routeMapKey(s.ApplicationID, s.ID)], s) {
			previous, _ := json.Marshal(effectiveTargets(next, s))
			after, _ := json.Marshal(targets)
			changed = changed || string(previous) != string(after)
			next.RuntimeTargets[key] = targets
		}
		for _, t := range effectiveTargets(next, s) {
			k := healthKey(s.ApplicationID, t)
			if v, ok := updates[k]; ok && next.Targets[k].ObservedAt.Equal(before.Targets[k].ObservedAt) {
				changed = changed || v.Healthy != next.Targets[k].Healthy
				next.Targets[k] = v
			}
		}
	}
	if changed {
		if err := e.commit(ctx, next); err != nil {
			e.lastError = "GATEWAY_HEALTH_APPLY_FAILED: " + err.Error()
		}
	} else {
		e.state.Targets = next.Targets
	}
}

// 有界并发探测避免单个故障目标串行拖延整批 readiness。
func (e *TinySLB) probeTargets(ctx context.Context, targets map[string]BackendTarget) map[string]bool {
	type job struct {
		key    string
		target BackendTarget
	}
	jobs := make(chan job)
	result := make(map[string]bool, len(targets))
	var mu sync.Mutex
	var workers sync.WaitGroup
	for i := 0; i < min(len(targets), 32); i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			for item := range jobs {
				healthy := ctx.Err() == nil && e.probe(ctx, item.target)
				mu.Lock()
				result[item.key] = healthy
				mu.Unlock()
			}
		}()
	}
	for key, target := range targets {
		jobs <- job{key, target}
	}
	close(jobs)
	workers.Wait()
	return result
}

// HealthTick 仅供网关自身的后台循环使用，RPC 兼容入口只读回状态。
func (e *TinySLB) HealthTick(ctx context.Context) (Status, error) {
	e.healthMu.Lock()
	defer e.healthMu.Unlock()
	if err := ctx.Err(); err != nil {
		return Status{}, err
	}
	if time.Since(e.lastHealthTick) >= e.interval {
		e.lastHealthTick = time.Now()
		e.tick(ctx)
	}
	return e.Status(ctx)
}
