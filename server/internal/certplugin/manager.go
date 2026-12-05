package certplugin

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"golang.org/x/crypto/acme"
)

type Manager struct {
	mu         sync.RWMutex
	operation  sync.Mutex
	root       string
	config     Config
	client     *acme.Client
	binder     Binder
	relay      *Relay
	records    map[string]*record
	challenges map[string]string
	lock       *os.File
	closed     bool
	wake       chan struct{}
	now        func() time.Time
	probeHTTP  func(context.Context, Gateway, string, string, string) error
	probeTLS   func(context.Context, Gateway, Binding) error
}

// New 在远端受限目录持久化账户和证书；文件锁防止两个实例同时续期。
func New(root string, config Config, binder Binder) (*Manager, error) {
	var err error
	config, err = config.Normalize()
	if err != nil {
		return nil, err
	}
	config.Gateways = slices.Clone(config.Gateways)
	if err := config.Validate(); err != nil {
		return nil, err
	}
	if binder == nil {
		return nil, errors.New("CERTIFICATE_BINDER_REQUIRED")
	}
	if err := os.MkdirAll(root, 0700); err != nil {
		return nil, err
	}
	if err := os.Chmod(root, 0700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(filepath.Join(root, "owner.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = lockOwner(lock); err != nil {
		lock.Close()
		return nil, errors.New("CERTIFICATE_OWNER_ALREADY_RUNNING")
	}
	fail := func(err error) (*Manager, error) { lock.Close(); return nil, err }
	config, client, err := loadAuthority(root, config)
	if err != nil {
		return fail(err)
	}
	records, err := loadRecords(root)
	if err != nil {
		return fail(err)
	}
	for key, r := range records {
		if r == nil || r.Request.ID != key {
			return fail(errors.New("CERTIFICATE_STATE_INVALID"))
		}
		if r.Status.State == "released" {
			if !validID.MatchString(key) || r.Request.OwnerID != config.OwnerID || r.Binding {
				return fail(errors.New("CERTIFICATE_STATE_INVALID"))
			}
			continue
		}
		if err = config.validateRequest(r.Request); err != nil {
			return fail(err)
		}
	}
	m := &Manager{root: root, config: config, binder: binder, records: records, challenges: map[string]string{}, lock: lock, wake: make(chan struct{}, 1), now: time.Now, probeHTTP: probeChallenge, probeTLS: probeBinding}
	m.client = client
	return m, nil
}

func (m *Manager) Close() error {
	m.operation.Lock()
	defer m.operation.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return nil
	}
	m.closed = true
	return m.lock.Close()
}

// Request 先持久化已批准声明，再唤醒远端调度；调用方断开不会取消签发。
func (m *Manager) Request(request Request) (Status, error) {
	if m.relay != nil {
		m.relay.operation.Lock()
		defer m.relay.operation.Unlock()
		if err := m.relay.authorizeRequest(request); err != nil {
			return Status{}, err
		}
	}
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if err := m.config.validateRequest(request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	if err := m.validateRequestOwnership(request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	r := m.records[request.ID]
	if r != nil && r.HandoverStaged {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_HANDOVER_PENDING")
	}
	if r != nil && r.Status.State == "released" {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_OWNER_RELEASED")
	}
	var previous record
	existed := r != nil
	if existed {
		previous = *r
	}
	if r == nil {
		request.Domains = slices.Clone(request.Domains)
		request.GatewayIDs = slices.Clone(request.GatewayIDs)
		r = &record{Request: request, Status: Status{ID: request.ID, OwnerID: request.OwnerID, Domains: slices.Clone(request.Domains), GatewayIDs: slices.Clone(request.GatewayIDs), State: "pending"}}
		m.records[request.ID] = r
	} else if !slices.Equal(r.Request.Domains, request.Domains) || !slices.Equal(r.Request.GatewayIDs, request.GatewayIDs) {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_REQUEST_CONFLICT")
	}
	if r.Status.ErrorCode != "" || r.Status.State == "failed" {
		r.Status.NextAttempt = time.Time{}
		r.Status.ErrorCode = ""
		if r.Status.State == "failed" {
			r.Status.State = "pending"
		}
	}
	if r.Status.State == "valid" && !r.Status.ExpiresAt.After(m.now().Add(30*24*time.Hour)) {
		r.Status.State = "renewing"
		r.Status.NextAttempt = time.Time{}
	}
	err := m.saveLocked()
	status := cloneStatus(r.Status)
	if err != nil {
		if existed {
			*r = previous
		} else {
			delete(m.records, request.ID)
		}
	}
	m.mu.Unlock()
	if err == nil {
		select {
		case m.wake <- struct{}{}:
		default:
		}
	}
	return status, err
}

func (m *Manager) Statuses() []Status {
	m.mu.RLock()
	defer m.mu.RUnlock()
	result := make([]Status, 0, len(m.records))
	for _, r := range m.records {
		result = append(result, cloneStatus(r.Status))
	}
	slices.SortFunc(result, func(a, b Status) int {
		if a.ID < b.ID {
			return -1
		}
		if a.ID > b.ID {
			return 1
		}
		return 0
	})
	return result
}

func cloneStatus(s Status) Status {
	s.Domains = slices.Clone(s.Domains)
	s.GatewayIDs = slices.Clone(s.GatewayIDs)
	return s
}

func (m *Manager) Ensure(ctx context.Context, request Request) (Status, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	m.operation.Lock()
	defer m.operation.Unlock()
	unlockRelay := func() {}
	if m.relay != nil {
		m.relay.operation.Lock()
		unlockRelay = m.relay.operation.Unlock
		defer func() { unlockRelay() }()
		if err := m.relay.authorizeRequest(request); err != nil {
			return Status{}, err
		}
	}
	if err := ctx.Err(); err != nil {
		return Status{}, err
	}
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if err := m.config.validateRequest(request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	if err := m.validateRequestOwnership(request); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	r := m.records[request.ID]
	if r != nil && r.HandoverStaged {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_HANDOVER_PENDING")
	}
	if r != nil && r.Status.State == "released" {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_OWNER_RELEASED")
	}
	if r == nil {
		request.Domains = slices.Clone(request.Domains)
		request.GatewayIDs = slices.Clone(request.GatewayIDs)
		r = &record{Request: request, Status: Status{ID: request.ID, OwnerID: request.OwnerID, Domains: slices.Clone(request.Domains), GatewayIDs: slices.Clone(request.GatewayIDs), State: "pending"}}
		m.records[request.ID] = r
	} else if !slices.Equal(r.Request.Domains, request.Domains) || !slices.Equal(r.Request.GatewayIDs, request.GatewayIDs) {
		m.mu.Unlock()
		return Status{}, errors.New("CERTIFICATE_REQUEST_CONFLICT")
	}
	if !r.Binding && r.Status.State == "valid" && r.Status.ExpiresAt.After(m.now().Add(30*24*time.Hour)) {
		status := cloneStatus(r.Status)
		m.mu.Unlock()
		return status, nil
	}
	r.Status.LastAttempt = m.now()
	r.Status.NextAttempt = m.now().Add(time.Hour)
	err := m.saveLocked()
	m.mu.Unlock()
	// 领域声明已固定；网络签发不能占用 relay 锁，否则双入口同时签发会相互等待。
	unlockRelay()
	unlockRelay = func() {}
	if err != nil {
		return Status{}, err
	}
	if r.Binding {
		err = m.restoreBindings(ctx, r)
	}
	if err == nil {
		err = m.issue(ctx, r)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err != nil {
		r.Status.ErrorCode = errorCode(err)
		if len(r.Current.CertificatePEM) > 0 && r.Status.ExpiresAt.After(m.now()) {
			r.Status.State = "valid"
		} else {
			r.Status.State = "failed"
		}
	} else {
		r.Status.ErrorCode = ""
		r.Status.NextAttempt = m.now().Add(24 * time.Hour)
	}
	if saveErr := m.saveLocked(); saveErr != nil {
		return cloneStatus(r.Status), saveErr
	}
	return cloneStatus(r.Status), err
}

// Run 仅执行已批准证书的自动续期，不依赖桌面进程存活。
func (m *Manager) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		m.mu.RLock()
		if m.closed {
			m.mu.RUnlock()
			return
		}
		requests := []Request{}
		for _, r := range m.records {
			if !r.HandoverStaged && r.Status.State != "released" && !r.Status.NextAttempt.After(m.now()) && (r.Binding || !r.Status.ExpiresAt.After(m.now().Add(30*24*time.Hour))) {
				requests = append(requests, r.Request)
			}
		}
		m.mu.RUnlock()
		for _, r := range requests {
			if ctx.Err() != nil {
				return
			}
			callCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
			_, _ = m.Ensure(callCtx, r)
			cancel()
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-m.wake:
		}
	}
}

func (m *Manager) commitBindings(ctx context.Context, r *record, candidate material) error {
	leaf, err := validateMaterial(candidate, r.Request.Domains, m.now())
	if err != nil {
		return err
	}
	m.mu.Lock()
	r.Previous = r.Current
	r.Candidate = candidate
	r.Binding = true
	err = m.saveLocked()
	m.mu.Unlock()
	if err != nil {
		return err
	}
	b := Binding{ID: r.Request.ID, Domains: r.Request.Domains, CertificatePEM: candidate.CertificatePEM, KeyPEM: candidate.KeyPEM}
	for _, g := range m.gateways(r.Request) {
		if err = m.binder.Bind(ctx, g, b); err != nil {
			break
		}
	}
	if err == nil {
		for _, g := range m.gateways(r.Request) {
			if err = m.probeTLS(ctx, g, b); err != nil {
				break
			}
		}
	}
	if err != nil {
		rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		if restoreErr := m.restoreBindings(rollbackCtx, r); restoreErr != nil {
			return restoreErr
		}
		return errors.New("CERTIFICATE_DISTRIBUTION_FAILED")
	}
	fingerprint := sha256.Sum256(leaf.Raw)
	m.mu.Lock()
	defer m.mu.Unlock()
	previousRecord := *r
	r.Current = candidate
	r.Previous = material{}
	r.PreviousGateways = nil
	r.Candidate = material{}
	r.Binding = false
	r.OrderURL = ""
	r.OrderKey = nil
	r.Status.State = "valid"
	r.Status.Provider = m.config.Provider
	r.Status.ExpiresAt = leaf.NotAfter.UTC()
	r.Status.Fingerprint = hex.EncodeToString(fingerprint[:])
	if err := m.saveLocked(); err != nil {
		// 远端已切换但提交日志失败时保留待恢复事实，不能仅在内存中宣称完成。
		*r = previousRecord
		return err
	}
	return nil
}

func (m *Manager) restoreBindings(ctx context.Context, r *record) error {
	b := Binding{ID: r.Request.ID, Domains: r.Request.Domains, CertificatePEM: r.Previous.CertificatePEM, KeyPEM: r.Previous.KeyPEM}
	if pair, err := tls.X509KeyPair(r.Candidate.CertificatePEM, r.Candidate.KeyPEM); err == nil && len(pair.Certificate) > 0 {
		sum := sha256.Sum256(pair.Certificate[0])
		b.RollbackFingerprint = hex.EncodeToString(sum[:])
	}
	for _, g := range m.gateways(r.Request) {
		binding := b
		if previous, ok := r.PreviousGateways[g.ID]; ok {
			binding.CertificatePEM, binding.KeyPEM = previous.CertificatePEM, previous.KeyPEM
		}
		if m.binder.Restore(ctx, g, binding) != nil {
			return errors.New("CERTIFICATE_ROLLBACK_REQUIRED")
		}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	previousRecord := *r
	r.Binding = false
	r.Candidate = material{}
	r.Previous = material{}
	// 首次接管尚未成功时，各入口原材料仍是下一次重试的回退基线。
	if err := m.saveLocked(); err != nil {
		*r = previousRecord
		return err
	}
	return nil
}

func (m *Manager) gateways(r Request) []Gateway {
	result := []Gateway{}
	for _, g := range m.config.Gateways {
		if slices.Contains(r.GatewayIDs, g.ID) {
			result = append(result, g)
		}
	}
	return result
}

func errorCode(err error) string {
	// 外部 CA 和传输错误可能包含材料或环境地址，不直接暴露错误正文。
	for _, code := range []string{"CERTIFICATE_EAB_REQUIRED", "CERTIFICATE_EAB_INVALID", "CERTIFICATE_CA_DISCONTINUED", "CERTIFICATE_TERMS_REQUIRED", "CERTIFICATE_CHALLENGE_UNREACHABLE", "CERTIFICATE_ROLLBACK_REQUIRED", "CERTIFICATE_DISTRIBUTION_FAILED", "CERTIFICATE_DOMAIN_MISMATCH", "CERTIFICATE_VALIDITY_INVALID"} {
		if err.Error() == code {
			return code
		}
	}
	return "CERTIFICATE_ISSUANCE_FAILED"
}
