package application

import (
	"context"
	"sync"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type homeRequest struct {
	pkg         domain.Object
	manifest    plugins.Manifest
	declaration plugins.HomeCard
	instances   []domain.Object
	results     []domain.Object
}

func (q *homeRequest) adapter() *pluginAdapter {
	return registeredAdapter(q.manifest, q.pkg["builtin"] == true)
}

// 同一次刷新共用截止时间。按轮次交错读取各卡片的实例，慢实例不独占后续所有位置。
func (r *Runtime) collectHomeCards(ctx context.Context, state domain.State, requests []homeRequest) (domain.Object, error) {
	type job struct{ card, instance int }
	var jobs []job
	for i := 0; ; i++ {
		added := false
		for index := range requests {
			q := &requests[index]
			if q.adapter() != nil || i >= len(q.instances) {
				continue
			}
			if i == 0 {
				q.results = make([]domain.Object, len(q.instances))
			}
			jobs = append(jobs, job{index, i})
			added = true
		}
		if !added {
			break
		}
	}
	if len(jobs) > 0 {
		batch, cancel := context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
		queue := make(chan job, len(jobs))
		for _, j := range jobs {
			queue <- j
		}
		close(queue)
		var workers sync.WaitGroup
		for range min(4, len(jobs)) {
			workers.Go(func() {
				for j := range queue {
					if batch.Err() != nil {
						return
					}
					q := &requests[j.card]
					instance := q.instances[j.instance]
					if instance["status"] != "running" {
						continue
					}
					// 排队期间包或实例可能已停用，重新核对再发起只读动作。
					current, err := r.Store.LoadState(batch)
					if err != nil || !q.granted(state, current, instance) {
						continue
					}
					call, stop := context.WithTimeout(batch, 2*time.Second)
					result, err := r.readPluginHomeCardSummary(call, current, q.manifest, q.declaration, instance)
					if err == nil && call.Err() == nil {
						result["_instanceId"] = stringValue(instance["id"])
						q.results[j.instance] = result
					}
					stop()
				}
			})
		}
		workers.Wait()
	}
	current := state
	if len(jobs) != 0 {
		var err error
		current, err = r.Store.LoadState(ctx)
		if err != nil {
			return nil, err
		}
	}
	items := []domain.Object{}
	for i := range requests {
		q := &requests[i]
		// 回包时丢弃已撤权或改绑的结果。重新授权之后由下一次刷新读取。
		var instances, results []domain.Object
		for j, instance := range q.instances {
			if len(jobs) != 0 && !q.granted(state, current, instance) {
				continue
			}
			instances = append(instances, instance)
			if len(q.results) > j && q.results[j] != nil {
				results = append(results, q.results[j])
			}
		}
		if !hasRunningPluginHomeInstance(instances) {
			continue
		}
		var data domain.Object
		if adapter := q.adapter(); adapter != nil {
			if adapter.summary != nil {
				data = adapter.summary(current, instances)
			} else {
				data = instanceHomeSummary(current, q.manifest.ID, instances)
			}
		} else {
			data = mergePluginHomeCardSummaries(q.manifest.ID, instances, results, len(instances)-len(results))
		}
		items = append(items, pluginHomeCardObject(q.manifest, q.declaration, data))
	}
	return domain.Object{"items": items, "total": len(items)}, nil
}

func (q *homeRequest) granted(before, current domain.State, instance domain.Object) bool {
	if current.PluginChoices[packageChoiceKey(q.pkg)] != "" {
		return false
	}
	if q.pkg["builtin"] != true {
		pkg := findObject(current.PluginPackages, stringValue(q.pkg["id"]))
		if pkg == nil || pkg["digest"] != q.pkg["digest"] || pkg["builtin"] == true {
			return false
		}
	}
	active := findObject(current.PluginInstances, stringValue(instance["id"]))
	if active == nil || active["status"] != instance["status"] || pluginGrantRevision(active) != pluginGrantRevision(instance) {
		return false
	}
	id := stringValue(instance["serverId"])
	return inventoryConnection(findObject(current.Servers, id)) == inventoryConnection(findObject(before.Servers, id))
}
