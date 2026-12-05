package sqlite

import (
	"errors"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
)

func TestMonitoringRebindPreservesNormalizedOnlyHistoryAndRollsBack(t *testing.T) {
	for _, fail := range []bool{false, true} {
		t.Run(map[bool]string{false: "提交", true: "回滚"}[fail], func(t *testing.T) {
			ctx := t.Context()
			store := openMaintenanceTestStore(t, ctx)
			defer store.Close()
			seedOldNormalizedHistory(t, ctx, store)
			maintenanceExec(t, ctx, store, `UPDATE metric_samples SET labels = '{"serverId":"srv_old","other":"keep"}'`)
			maintenanceExec(t, ctx, store, `UPDATE swarm_snapshots SET nodes = '[{"id":"node_real","serverId":"srv_old"}]'`)
			if fail {
				maintenanceExec(t, ctx, store, `CREATE TRIGGER refuse_rebind BEFORE UPDATE ON metric_aggregates BEGIN SELECT RAISE(ABORT,'fixture'); END`)
			}
			err := store.MutateMonitoringAgentBinding(ctx, "srv_old", "srv_new", func(s *domain.State) error {
				s.MonitoringAgents = []domain.Object{{"id": "same_agent", "serverId": "srv_new"}}
				return nil
			})
			if (err != nil) != fail {
				t.Fatal("事务结果不符", err)
			}
			target := "srv_new"
			if fail {
				target = "srv_old"
			}
			for _, table := range []string{"metric_samples", "metric_aggregates", "swarm_snapshots"} {
				var count int
				if err := store.db.QueryRowContext(ctx, "SELECT count(*) FROM "+table+" WHERE server_id = ?", target).Scan(&count); err != nil || count != 1 {
					t.Fatal("表中独有历史丢失", table, err)
				}
			}
			var targetID, labels, nodes string
			_ = store.db.QueryRowContext(ctx, "SELECT target_id, labels FROM metric_samples").Scan(&targetID, &labels)
			_ = store.db.QueryRowContext(ctx, "SELECT nodes FROM swarm_snapshots").Scan(&nodes)
			if targetID != target {
				t.Fatal("样本目标未映射")
			}
			if !fail && (labels != `{"serverId":"srv_new","other":"keep"}` || nodes != `[{"id":"node_real","serverId":"srv_new"}]`) {
				t.Fatal("标签或节点映射错误", labels, nodes)
			}
			s, _ := store.LoadState(ctx)
			if fail && len(s.MonitoringAgents) > 0 {
				t.Fatal("SQL失败但状态已经提交")
			}
			sentinel := errors.New("CAS")
			if err := store.MutateMonitoringAgentBinding(ctx, "srv_old", "srv_new", func(*domain.State) error { return sentinel }); !errors.Is(err, sentinel) {
				t.Fatal("未保留CAS错误")
			}
		})
	}
}
