package application

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 真实 SSH 传输下只模拟远端检查点，确认 Worker 重启会先恢复再结束，不重复切换入口。
func TestCertificateHandoverWorkerResumesRecoveryBeforeNewChanges(t *testing.T) {
	for _, phase := range []string{"prepared", "switching", "restoring", "rolled_back", "completed", "terminal_failed"} {
		t.Run(phase, func(t *testing.T) {
			runtime, store, ctx := newTaskTestRuntime(t)
			calls := []string{}
			_, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
				switch {
				case strings.HasPrefix(command, "docker container inspect --format '{{json .Config.Labels}}'"):
					return `{"iquops.owner":"iquops","iquops.plugin-instance":"cert-plugin","iquops.plugin-id":"iquops-cert"}`, 0
				case strings.Contains(command, "gateway-mutations.lock"):
					return "locked\n", 0
				case strings.HasPrefix(command, "python3 -c "):
					_, _ = io.Copy(io.Discard, input)
					if strings.HasSuffix(command, "'status'") {
						calls = append(calls, "status")
						remotePhase := phase
						if phase == "terminal_failed" {
							remotePhase = "rolled_back"
						}
						return `{"phase":"` + remotePhase + `"}`, 0
					}
					if strings.HasSuffix(command, "'rollback'") {
						calls = append(calls, "rollback")
						return `{"phase":"rolled_back"}`, 0
					}
				}
				t.Error("恢复不应执行新的入口变更", command)
				return "", 1
			})
			server["id"], server["secretAssetIds"] = "gateway-one", []string{"ssh-key"}
			state := handoverState()
			original := cloneObject(state.Certificates[0])
			task := newTask(string(certificateHandoverAction), "server", "gateway-one", "示例网关", domain.Object{"pluginInstanceId": "cert-plugin", "certificateIds": []string{"certificate-one"}, "originalCertificates": []domain.Object{original}})
			err := store.MutateStateWithSecretMaterials(ctx, map[string]string{"ssh-material": key}, func(current *domain.State) error {
				*current = state
				current.Servers = []domain.Object{server}
				current.SecretAssets = []domain.Object{{"id": "ssh-key", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "ssh-material"}}
				if phase != "prepared" {
					current.Certificates[0]["name"] = "更新后的显示名称"
					current.Certificates[0]["signingOwnerId"], current.Certificates[0]["signingHandoverId"] = "cert-plugin", task.ID
				}
				if phase == "terminal_failed" {
					task.Status = "failed"
					current.Servers[0]["certificateHandoverRecoveryOperationId"] = task.ID
				}
				return enqueueTaskRequest(ctx, current, &task)
			})
			if err != nil {
				t.Fatal(err)
			}
			if phase != "terminal_failed" && task.Status != "pending_confirmation" {
				t.Fatal("缺少最终确认")
			}
			if phase != "terminal_failed" {
				if _, err = runtime.ConfirmTask(ctx, task.ID); err != nil {
					t.Fatal(err)
				}
			}
			if _, err = runtime.RunWorkerOnce(ctx); err != nil {
				t.Fatal(err)
			}
			state, err = store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			completed := findTask(state.Tasks, task.ID)
			if phase == "completed" {
				if completed.Status != "succeeded" || len(calls) != 1 {
					t.Fatal(completed, calls)
				}
			} else {
				if completed.Status != "failed" || stringValue(state.Certificates[0]["signingOwnerId"]) != "" {
					t.Fatal("恢复未清除本次新负责人", completed, state.Certificates[0])
				}
				if phase != "prepared" && state.Certificates[0]["name"] != "更新后的显示名称" {
					t.Fatal("回退覆盖了显示名称")
				}
				if phase != "rolled_back" && phase != "terminal_failed" && len(calls) != 2 {
					t.Fatal(calls)
				}
			}
			if stringValue(state.Servers[0]["certificateHandoverRecoveryOperationId"]) != "" {
				t.Fatal("恢复后仍未释放资源锁")
			}
			raw, _ := json.Marshal(state)
			if strings.Contains(string(raw), "PRIVATE KEY") {
				t.Fatal("任务持久化了私钥")
			}
		})
	}
}
