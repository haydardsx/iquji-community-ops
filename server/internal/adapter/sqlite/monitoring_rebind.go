package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// MutateMonitoringAgentBinding 将身份 CAS 和规范化历史一起提交；不从有限的内存窗口重建历史表。
func (s *Store) MutateMonitoringAgentBinding(ctx context.Context, oldID, newID string, fn func(*domain.State) error) error {
	if oldID == "" || newID == "" || oldID == newID {
		return errors.New("MONITORING_REBIND_IDENTITY_INVALID")
	}
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	defer conn.ExecContext(context.Background(), "ROLLBACK")
	state, err := loadStateConn(ctx, conn)
	if err != nil {
		return err
	}
	if err = checkTaskClaim(ctx, state); err != nil {
		return err
	}
	if err = fn(&state); err != nil {
		return err
	}
	source := domain.FindObjectBy(state.MonitoringAgents, "serverId", newID)
	var normalizedID string
	err = conn.QueryRowContext(ctx, "SELECT id FROM monitoring_agents WHERE server_id = ?", oldID).Scan(&normalizedID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && normalizedID != domain.StringValue(source["id"]) {
		return errors.New("MONITORING_REBIND_IDENTITY_INVALID")
	}
	for _, table := range []string{"metric_samples", "metric_aggregates"} {
		// 仅替换匹配的服务器标识；容器、应用及 Swarm 的真实资源 ID 保持原值。
		_, err = conn.ExecContext(ctx, `UPDATE `+table+` SET server_id = CASE WHEN server_id = ? THEN ? ELSE server_id END,
   target_id = CASE WHEN target_kind = 'server' AND target_id = ? THEN ? ELSE target_id END,
   labels = CASE WHEN json_extract(labels, '$.serverId') = ? THEN json_set(labels, '$.serverId', ?) ELSE labels END
   WHERE server_id = ? OR (target_kind = 'server' AND target_id = ?) OR json_extract(labels, '$.serverId') = ?`, oldID, newID, oldID, newID, oldID, newID, oldID, oldID, oldID)
		if err != nil {
			return err
		}
	}
	rows, err := conn.QueryContext(ctx, "SELECT id, server_id, nodes FROM swarm_snapshots")
	if err != nil {
		return err
	}
	type row struct{ id, serverID, nodes string }
	var changed []row
	for rows.Next() {
		var value row
		if err = rows.Scan(&value.id, &value.serverID, &value.nodes); err != nil {
			rows.Close()
			return err
		}
		var nodes []domain.Object
		if err = json.Unmarshal([]byte(value.nodes), &nodes); err != nil {
			rows.Close()
			return err
		}
		touched := value.serverID == oldID
		if touched {
			value.serverID = newID
		}
		for _, node := range nodes {
			if node["id"] == oldID {
				node["id"] = newID
				touched = true
			}
			if node["serverId"] == oldID {
				node["serverId"] = newID
				touched = true
			}
		}
		if touched {
			data, marshalErr := json.Marshal(nodes)
			if marshalErr != nil {
				rows.Close()
				return marshalErr
			}
			value.nodes = string(data)
			changed = append(changed, value)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, value := range changed {
		if _, err = conn.ExecContext(ctx, "UPDATE swarm_snapshots SET server_id = ?, nodes = ? WHERE id = ?", value.serverID, value.nodes, value.id); err != nil {
			return err
		}
	}
	// 兼容此前直接写入规范化 Agent 表的版本，目标占位不代表真实安装。
	if _, err = conn.ExecContext(ctx, "DELETE FROM monitoring_agents WHERE server_id = ? AND status = 'not_installed'", newID); err != nil {
		return err
	}
	if _, err = conn.ExecContext(ctx, "UPDATE monitoring_agents SET server_id = ? WHERE server_id = ?", newID, oldID); err != nil {
		return err
	}
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	if _, err = conn.ExecContext(ctx, "UPDATE app_state SET state = ?, updated_at = ? WHERE id = ?", string(data), domain.Now(), currentStateID); err != nil {
		return err
	}
	_, err = conn.ExecContext(ctx, "COMMIT")
	return err
}
