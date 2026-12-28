package application

import (
	"context"
	"sync"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 只有查询运行状态才采样 HTTP，日志、终端和操作前的归属检查无需等待业务响应。
func (r *Runtime) observeRuntimeHealth(ctx context.Context, input ApplicationServiceInput, snapshot *ApplicationRuntimeSnapshot) {
	if len(input.Readiness) == 0 || snapshot.Availability != "available" || snapshot.RuntimeKind != input.RuntimeKind {
		return
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return
	}
	app := findObject(state.Applications, input.ApplicationID)
	if app == nil {
		return
	}
	single := input.RuntimeKind == runtimeKindDocker
	runtime := domain.Object{"readiness": input.Readiness, "ports": input.Ports}
	nodes := map[string][]*ApplicationServiceState{}
	for index := range snapshot.Services {
		service := &snapshot.Services[index]
		if service.RunningReplicas < 1 || service.ServerID == "" || service.HealthStatus == "unhealthy" || service.HealthStatus == "starting" {
			continue
		}
		if single && service.ServerID != input.Server["id"] || !single && !runningReplicasOnTarget(service) {
			service.HealthStatus = "unhealthy"
			continue
		}
		nodes[service.ServerID] = append(nodes[service.ServerID], service)
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	var group sync.WaitGroup
	for id, services := range nodes {
		group.Go(func() {
			server := findObject(state.Servers, id)
			if server == nil || !serverAvailableToProject(server, stringValue(app["projectId"])) {
				return
			}
			peer, err := r.containerPeer(ctx, state, id)
			if err != nil {
				for _, service := range services {
					service.HealthStatus = "unhealthy"
				}
				return
			}
			defer peer.client.Close()
			remote := &applicationSSHRemote{client: peer.client}
			for _, service := range services {
				if err := checkHTTPReplicas(ctx, remote, service.ServiceID, input.Network, service.RunningReplicas, single, runtime, false); err != nil {
					service.HealthStatus = "unhealthy"
				} else {
					service.HealthStatus = "healthy"
				}
			}
		})
	}
	group.Wait()
	snapshot.Status = applicationRuntimeStatus(snapshot.Services)
}

// Swarm 按槽位固定节点。任务尚未归属或已经漂移时，不能借另一台主机的响应证明健康。
func runningReplicasOnTarget(service *ApplicationServiceState) bool {
	count := 0
	for _, task := range service.Tasks {
		if task.Status == "running" {
			if task.ServerID != service.ServerID {
				return false
			}
			count++
		}
	}
	return count == service.RunningReplicas
}
