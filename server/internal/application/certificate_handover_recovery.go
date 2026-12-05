package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) markCertificateHandover(ctx context.Context, task domain.Task, pending bool) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		server := findObject(state.Servers, task.TargetID)
		if server == nil {
			return errors.New("SERVER_NOT_FOUND")
		}
		if pending {
			server["certificateHandoverRecoveryOperationId"] = task.ID
		} else if server["certificateHandoverRecoveryOperationId"] == task.ID {
			delete(server, "certificateHandoverRecoveryOperationId")
		}
		return nil
	})
}

// 终态失败也可能等待远端看门狗恢复；回读后补偿本地负责人，期间保留资源占用。
func (r *Runtime) reconcileCertificateHandovers(ctx context.Context) error {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	for _, server := range state.Servers {
		id := stringValue(server["certificateHandoverRecoveryOperationId"])
		if id == "" {
			continue
		}
		task := findTask(state.Tasks, id)
		if task == nil || domain.IsTaskActive(task.Status) {
			continue
		}
		p := certificateHandoverPlan{server: server, instance: findObject(state.PluginInstances, stringValue(task.Payload["pluginInstanceId"])), certificates: objectSlice(task.Payload["originalCertificates"])}
		if p.instance == nil {
			return errors.New("CERTIFICATE_HANDOVER_RECOVERY_REQUIRED")
		}
		bounded, cancel := context.WithTimeout(ctx, 8*time.Second)
		client, connectErr := r.certificateHandoverClient(bounded, state, p)
		if connectErr != nil {
			cancel()
			continue
		}
		value, readErr := handoverRemote(bounded, client, "status", domain.Object{"directory": "/opt/iquops/maintenance/certificate-handover/" + task.ID})
		client.Close()
		cancel()
		if readErr != nil {
			continue
		}
		if value["phase"] == "prepared" || value["phase"] == "switching" || value["phase"] == "restoring" {
			recovery, stop := context.WithTimeout(ctx, 30*time.Second)
			peer, connectErr := r.certificateHandoverClient(recovery, state, p)
			if connectErr == nil {
				value, readErr = handoverRemote(recovery, peer, "rollback", domain.Object{"id": task.ID, "directory": "/opt/iquops/maintenance/certificate-handover/" + task.ID, "socket": pluginRemoteRoot(p.instance) + "/rpc/plugin.sock", "certificateIds": p.ids(), "domains": certificateHandoverDomains(p)})
				peer.Close()
			} else {
				readErr = connectErr
			}
			stop()
			if readErr != nil {
				continue
			}
		}
		if value["phase"] == "rolled_back" {
			if err = r.restoreHandoverOwners(ctx, *task, p); err != nil {
				return err
			}
		}
		if value["phase"] == "completed" || value["phase"] == "rolled_back" {
			if err = r.markCertificateHandover(ctx, *task, false); err != nil {
				return err
			}
		}
	}
	return nil
}
