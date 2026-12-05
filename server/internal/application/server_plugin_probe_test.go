package application

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestServerPluginProbeNegotiatesProtocolWithoutMutatingInstance(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	methods := []string{}
	client, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		if strings.HasPrefix(command, "docker service inspect") {
			return `{"iquops.owner":"iquops","iquops.plugin-instance":"plugin-probe","iquops.plugin-id":"iquops-tinyslb"}`, 0
		}
		if !strings.HasPrefix(command, "curl ") {
			t.Errorf("探测执行了非只读命令 %s", command)
			return "", 1
		}
		var request struct {
			ID     string        `json:"id"`
			Method string        `json:"method"`
			Params domain.Object `json:"params"`
		}
		if json.NewDecoder(input).Decode(&request) != nil {
			return "", 1
		}
		methods = append(methods, request.Method)
		result := domain.Object{}
		switch request.Method {
		case "plugin.handshake":
			if numberValue(request.Params["protocolVersion"]) != 1 {
				t.Error("未发送协议协商版本")
				return "", 1
			}
			result = domain.Object{"id": "iquops-tinyslb", "version": "1.0.0", "protocolVersion": 1}
		case "plugin.health":
			result = domain.Object{"status": "healthy"}
		default:
			t.Errorf("探测执行了生命周期动作 %s", request.Method)
			return "", 1
		}
		raw, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": request.ID, "result": result})
		return string(raw), 0
	})
	defer client.Close()
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{{"id": "plugin-probe", "serverId": server["id"], "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	result := domain.Object{"metrics": domain.Object{"ssh": true}, "checkedAt": domain.Now()}
	if err := r.probeServerPlugins(ctx, ServerRuntimeExecutionInput{Server: server, SSHKey: key}, result); err != nil {
		t.Fatal(err)
	}
	observation := objectMapFromAny(objectMapFromAny(result["pluginProbes"])["plugin-probe"])
	if observation["status"] != "healthy" || len(methods) != 2 {
		t.Fatal("实例未通过真实协议探测", observation, methods)
	}
}
