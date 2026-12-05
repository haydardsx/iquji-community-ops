package certplugin

import (
	"context"
	"errors"
	"time"
)

// Release 永久停止此资产的自动续期，保留受限材料与已分发证书，供审计和恢复。
func (m *Manager) Release(ctx context.Context, owner, id string) (Status, error) {
	m.operation.Lock()
	defer m.operation.Unlock()
	if err := ctx.Err(); err != nil {
		return Status{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return Status{}, errors.New("CERTIFICATE_PLUGIN_CLOSED")
	}
	if owner != m.config.OwnerID {
		return Status{}, errors.New("CERTIFICATE_OWNER_MISMATCH")
	}
	if !validID.MatchString(id) {
		return Status{}, errors.New("CERTIFICATE_REQUEST_INVALID")
	}
	r := m.records[id]
	if r == nil {
		// 即使签发尚未入队，也保存释放事实，防止延迟重试重新创建该资产。
		r = &record{Request: Request{ID: id, OwnerID: owner}, Status: Status{ID: id, OwnerID: owner, State: "released"}}
		m.records[id] = r
		if err := m.saveLocked(); err != nil {
			delete(m.records, id)
			return Status{}, err
		}
		return cloneStatus(r.Status), nil
	}
	if r.Binding {
		return Status{}, errors.New("CERTIFICATE_ROLLBACK_REQUIRED")
	}
	previous := r.Status
	r.Status.State, r.Status.ErrorCode, r.Status.NextAttempt = "released", "", time.Time{}
	if err := m.saveLocked(); err != nil {
		r.Status = previous
		return Status{}, err
	}
	return cloneStatus(r.Status), nil
}
