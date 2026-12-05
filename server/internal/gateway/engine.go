package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// TinySLB 在远端保存唯一声明；控制面断开不停止探活或转发。
type TinySLB struct {
	healthMu       sync.Mutex
	lastHealthTick time.Time
	mu             sync.Mutex
	driver         IngressDriver
	directory      string
	state          Snapshot
	lastError      string
	owner          *os.File
	probe          func(context.Context, BackendTarget) bool
	interval       time.Duration
	discover       func(context.Context, string, BackendSource) ([]BackendTarget, error)
}

func Open(ctx context.Context, directory string, driver IngressDriver) (*TinySLB, error) {
	if driver == nil || !driver.Capabilities().Routes {
		return nil, ErrUnsupported
	}
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	owner, err := os.OpenFile(filepath.Join(directory, "owner.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = lockOwner(owner); err != nil {
		_ = owner.Close()
		return nil, errors.New("GATEWAY_ALREADY_RUNNING")
	}
	success := false
	defer func() {
		if !success {
			_ = owner.Close()
		}
	}()
	e := &TinySLB{owner: owner, driver: driver, directory: directory, probe: probeHTTP, interval: 5 * time.Second, state: Snapshot{Applications: map[string]AppliedRevision{}, Routes: map[string]RouteSpec{}, Targets: map[string]TargetHealth{}}}
	raw, err := os.ReadFile(filepath.Join(directory, "state.json"))
	if err == nil {
		err = json.Unmarshal(raw, &e.state)
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if e.state.Applications == nil || e.state.Routes == nil || e.state.Targets == nil {
		return nil, errors.New("GATEWAY_STATE_INVALID")
	}
	for k, route := range e.state.Routes {
		if k != routeMapKey(route.ApplicationID, route.ID) || validateRoute(route) != nil {
			return nil, errors.New("GATEWAY_STATE_INVALID")
		}
	}
	if err = validateOwnership(e.state); err != nil {
		return nil, err
	}
	// 未完成的事务在重新启动时恢复旧配置，不在失去调用者后擅自切流。
	if err = e.driver.Apply(ctx, e.state); err != nil {
		return nil, err
	}
	_ = os.Remove(filepath.Join(directory, "pending.json"))
	success = true
	return e, nil
}

// Close 在 Run 与所有请求停止后释放实例独占锁。
func (e *TinySLB) Close() error               { return e.owner.Close() }
func (e *TinySLB) Capabilities() Capabilities { return e.driver.Capabilities() }
func (e *TinySLB) Status(ctx context.Context) (Status, error) {
	if err := ctx.Err(); err != nil {
		return Status{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	s := copySnapshot(e.state)
	return Status{Driver: e.driver.Capabilities().Driver, Applications: s.Applications, Routes: s.Routes, Targets: s.Targets, RuntimeTargets: s.RuntimeTargets, LastError: e.lastError}, nil
}
func (e *TinySLB) BindCertificate(ctx context.Context, b CertificateBinding) (CertificateStatus, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.driver.BindCertificate(ctx, b)
}
func (e *TinySLB) SyncRoute(ctx context.Context, s RouteSpec) (AppliedRevision, error) {
	if err := validateRoute(s); err != nil {
		return AppliedRevision{}, err
	}
	e.mu.Lock()
	existing, exists := e.state.Routes[routeMapKey(s.ApplicationID, s.ID)]
	if exists && existing.Revision == s.Revision {
		defer e.mu.Unlock()
		if !equalRoute(existing, s) {
			return AppliedRevision{}, errors.New("GATEWAY_REVISION_REUSED")
		}
		return AppliedRevision{ApplicationID: s.ApplicationID, Revision: s.Revision}, e.verifyApplied(ctx)
	}
	if exists && existing.Revision != s.ExpectedRevision || !exists && s.ExpectedRevision != "" {
		e.mu.Unlock()
		return AppliedRevision{}, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	e.mu.Unlock()
	health, runtime, err := e.waitReady(ctx, []RouteSpec{s})
	if err != nil {
		return AppliedRevision{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	key := routeMapKey(s.ApplicationID, s.ID)
	old, exists := e.state.Routes[key]
	if exists && old.Revision == s.Revision {
		if !equalRoute(old, s) {
			return AppliedRevision{}, errors.New("GATEWAY_REVISION_REUSED")
		}
		return AppliedRevision{ApplicationID: s.ApplicationID, Revision: s.Revision}, e.verifyApplied(ctx)
	}
	if exists && old.Revision != s.ExpectedRevision || !exists && s.ExpectedRevision != "" {
		return AppliedRevision{}, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	next := copySnapshot(e.state)
	next.Routes[key] = s
	for k, v := range health {
		next.Targets[k] = v
	}
	if next.RuntimeTargets == nil {
		next.RuntimeTargets = map[string][]BackendTarget{}
	}
	for key, targets := range runtime {
		next.RuntimeTargets[key] = targets
	}
	applied := AppliedRevision{ApplicationID: s.ApplicationID, Revision: s.Revision, AppliedAt: time.Now().UTC()}
	next.Applications[s.ApplicationID] = applied
	return applied, e.commit(ctx, next)
}
func (e *TinySLB) SyncRoutes(ctx context.Context, b RouteBatch) (AppliedRevision, error) {
	if b.ApplicationID == "" || b.Revision == "" {
		return AppliedRevision{}, errors.New("GATEWAY_BATCH_INVALID")
	}
	seen := map[string]bool{}
	for _, s := range b.Routes {
		if s.ApplicationID != b.ApplicationID || seen[s.ID] {
			return AppliedRevision{}, errors.New("GATEWAY_BATCH_INVALID")
		}
		seen[s.ID] = true
		if err := validateRoute(s); err != nil {
			return AppliedRevision{}, err
		}
	}
	e.mu.Lock()
	current := e.state.Applications[b.ApplicationID]
	if current.Revision == b.Revision {
		matches := batchMatches(e.state, b)
		defer e.mu.Unlock()
		if !matches {
			return AppliedRevision{}, errors.New("GATEWAY_REVISION_REUSED")
		}
		return current, e.verifyApplied(ctx)
	}
	if current.Revision != b.ExpectedRevision {
		e.mu.Unlock()
		return AppliedRevision{}, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	e.mu.Unlock()
	health, runtime, err := e.waitReady(ctx, b.Routes)
	if err != nil {
		return AppliedRevision{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	old := e.state.Applications[b.ApplicationID]
	if old.Revision == b.Revision {
		count := 0
		for _, s := range e.state.Routes {
			if s.ApplicationID == b.ApplicationID {
				count++
			}
		}
		if count != len(b.Routes) {
			return AppliedRevision{}, errors.New("GATEWAY_REVISION_REUSED")
		}
		for _, s := range b.Routes {
			if !equalRoute(e.state.Routes[routeMapKey(s.ApplicationID, s.ID)], s) {
				return AppliedRevision{}, errors.New("GATEWAY_REVISION_REUSED")
			}
		}
		return old, e.verifyApplied(ctx)
	}
	if old.Revision != b.ExpectedRevision {
		return AppliedRevision{}, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	next := copySnapshot(e.state)
	for k, s := range next.Routes {
		if s.ApplicationID == b.ApplicationID {
			delete(next.Routes, k)
		}
	}
	for _, s := range b.Routes {
		next.Routes[routeMapKey(s.ApplicationID, s.ID)] = s
	}
	for k, v := range health {
		next.Targets[k] = v
	}
	if next.RuntimeTargets == nil {
		next.RuntimeTargets = map[string][]BackendTarget{}
	}
	for key, targets := range runtime {
		next.RuntimeTargets[key] = targets
	}
	applied := AppliedRevision{ApplicationID: b.ApplicationID, Revision: b.Revision, AppliedAt: time.Now().UTC()}
	next.Applications[b.ApplicationID] = applied
	return applied, e.commit(ctx, next)
}
func (e *TinySLB) RemoveRoute(ctx context.Context, key RouteKey, expected string) (AppliedRevision, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	k := routeMapKey(key.ApplicationID, key.ID)
	old, exists := e.state.Routes[k]
	if !exists {
		return AppliedRevision{ApplicationID: key.ApplicationID}, nil
	}
	if expected == "" || old.Revision != expected {
		return AppliedRevision{}, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	next := copySnapshot(e.state)
	delete(next.Routes, k)
	applied := AppliedRevision{ApplicationID: key.ApplicationID, Revision: marker(expected + "/remove/" + key.ID), AppliedAt: time.Now().UTC()}
	next.Applications[key.ApplicationID] = applied
	return applied, e.commit(ctx, next)
}
func (e *TinySLB) verifyApplied(ctx context.Context) error {
	if verifier, ok := e.driver.(interface {
		VerifyApplied(context.Context, Snapshot) error
	}); ok {
		return verifier.VerifyApplied(ctx, copySnapshot(e.state))
	}
	return nil
}
func batchMatches(state Snapshot, b RouteBatch) bool {
	count := 0
	for _, s := range state.Routes {
		if s.ApplicationID == b.ApplicationID {
			count++
		}
	}
	if count != len(b.Routes) {
		return false
	}
	for _, s := range b.Routes {
		if !equalRoute(state.Routes[routeMapKey(s.ApplicationID, s.ID)], s) {
			return false
		}
	}
	return true
}
func (e *TinySLB) commit(ctx context.Context, next Snapshot) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	liveRoutes := map[string]bool{}
	for _, s := range next.Routes {
		liveRoutes[runtimeTargetKey(s)] = true
	}
	for key := range next.RuntimeTargets {
		if !liveRoutes[key] {
			delete(next.RuntimeTargets, key)
		}
	}
	used := map[string]bool{}
	for _, s := range next.Routes {
		for _, t := range effectiveTargets(next, s) {
			used[healthKey(s.ApplicationID, t)] = true
		}
	}
	for k := range next.Targets {
		if !used[k] {
			delete(next.Targets, k)
		}
	}
	if err := validateOwnership(next); err != nil {
		return err
	}
	data, _ := json.Marshal(next)
	if err := atomicFile(filepath.Join(e.directory, "pending.json"), data, 0600); err != nil {
		return err
	}
	if err := e.driver.Apply(ctx, next); err != nil {
		// 返回错误时入口可能已经加载候选配置；协调器必须核验恢复，不能只保留内存旧值。
		restore, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		if rollback := e.driver.Apply(restore, e.state); rollback != nil {
			e.lastError = "GATEWAY_ROLLBACK_FAILED"
			return errors.New("GATEWAY_ROLLBACK_FAILED")
		}
		_ = os.Remove(filepath.Join(e.directory, "pending.json"))
		e.lastError = err.Error()
		return err
	}
	if err := atomicFile(filepath.Join(e.directory, "state.json"), data, 0600); err != nil {
		restore, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		if rollback := e.driver.Apply(restore, e.state); rollback != nil {
			e.lastError = "GATEWAY_ROLLBACK_FAILED"
			return errors.New("GATEWAY_ROLLBACK_FAILED")
		}
		e.lastError = "GATEWAY_STATE_PERSIST_FAILED"
		return err
	}
	e.state = copySnapshot(next)
	e.lastError = ""
	_ = os.Remove(filepath.Join(e.directory, "pending.json"))
	return nil
}
func equalRoute(a, b RouteSpec) bool {
	a.ExpectedRevision = ""
	b.ExpectedRevision = ""
	// 服务声明相同时，Swarm 自动替换 task 不改变调用者的幂等声明。
	if len(a.Sources) > 0 && len(b.Sources) > 0 {
		a.Targets = nil
		b.Targets = nil
	}
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}
func copySnapshot(s Snapshot) Snapshot {
	raw, _ := json.Marshal(s)
	var next Snapshot
	_ = json.Unmarshal(raw, &next)
	return next
}
func validateOwnership(s Snapshot) error {
	owners := map[string][]RouteSpec{}
	for _, route := range s.Routes {
		for _, d := range route.Domains {
			for _, rule := range route.Rules {
				k := d.Name + "\x00" + rule.Path
				for _, owner := range owners[k] {
					if routeMapKey(owner.ApplicationID, owner.ID) != routeMapKey(route.ApplicationID, route.ID) && !upgradeSharesBackend(owner, route, d.Name) {
						return errors.New("GATEWAY_ROUTE_CONFLICT")
					}
				}
				owners[k] = append(owners[k], route)
			}
		}
	}
	return nil
}
func atomicFile(path string, data []byte, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".pending-*")
	if err != nil {
		return err
	}
	name := f.Name()
	defer os.Remove(name)
	if err = f.Chmod(mode); err == nil {
		_, err = f.Write(data)
	}
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(name, path)
	}
	return err
}

func (e *TinySLB) RemoveCertificate(ctx context.Context, domain, fingerprint string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	remover, ok := e.driver.(interface {
		RemoveCertificate(context.Context, string, string) error
	})
	if !ok {
		return ErrUnsupported
	}
	return remover.RemoveCertificate(ctx, domain, fingerprint)
}
