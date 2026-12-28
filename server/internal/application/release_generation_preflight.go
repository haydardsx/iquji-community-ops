package application

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 同时保留旧代所需的内存按当前实际占用和新副本数估算；调度与就绪仍需再次核验。
func generationMemoryRequired(currentBytes float64, currentReplicas, nextReplicas int) float64 {
	if currentReplicas < 1 {
		currentReplicas = 1
	}
	perReplica := currentBytes / float64(currentReplicas)
	if perReplica < 64*1024*1024 {
		perReplica = 64 * 1024 * 1024
	}
	return perReplica * float64(nextReplicas) * 1.25
}

func (r *Runtime) generationRemotePreflight(ctx context.Context, state domain.State, plan domain.Object) error {
	generation := objectMapFromAny(plan["generation"])
	if len(generation) == 0 || objectMapFromAny(objectMapFromAny(findObject(state.Applications, stringValue(plan["applicationId"])))["deploymentGenerations"])["pending"] != nil {
		return nil
	}
	manager, err := r.containerPeer(ctx, state, stringValue(plan["deploymentManagerServerId"]))
	if err != nil {
		return err
	}
	defer manager.client.Close()
	previous := objectSlice(generation["previousServices"])
	appID := stringValue(plan["applicationId"])
	single := configuredRuntimeKind(plan) == runtimeKindDocker
	current := objectMapFromAny(objectMapFromAny(findObject(state.Applications, appID)["deploymentGenerations"])["current"])
	if len(previous) == 0 && len(current) == 0 {
		return nil
	}
	required := map[string]float64{}
	for _, candidate := range objectSlice(generation["services"]) {
		old := findObjectBy(previous, "slotKey", stringValue(candidate["slotKey"]))
		if old == nil {
			return errors.New("APPLICATION_GENERATION_BASE_REQUIRED")
		}
		found, err := inspectGenerationResource(ctx, manager, single, appID, old)
		if err != nil {
			return err
		}
		if found.id == "" || single && !found.running {
			return errors.New("APPLICATION_GENERATION_BASE_REQUIRED")
		}
		if id := stringValue(current["id"]); id != "" && id != found.releaseID {
			return errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		old["serviceId"] = found.id
		// 旧服务带独占挂载时，即使草稿已删掉卷，也不能声称可并存。
		if found.mounted {
			return errors.New("APPLICATION_CONTINUOUS_VOLUME_UNSUPPORTED")
		}
		sourceID := stringValue(old["serverId"])
		peer, err := r.containerPeer(ctx, state, sourceID)
		if err != nil {
			return err
		}
		command := "docker stats --no-stream --format '{{json .}}' " + shellQuote(found.id)
		if !single {
			command = "ids=$(docker ps -q --filter " + shellQuote("label=com.docker.swarm.service.id="+found.id) + "); test -n \"$ids\" && docker stats --no-stream --format '{{json .}}' $ids"
		}
		output, err := peer.call(ctx, command, nil, "APPLICATION_CAPACITY_QUERY_FAILED")
		_ = peer.client.Close()
		if err != nil {
			return err
		}
		used := 0.0
		count := 0
		for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
			var row domain.Object
			if json.Unmarshal([]byte(line), &row) != nil {
				return errors.New("APPLICATION_CAPACITY_QUERY_FAILED")
			}
			raw, _, _ := strings.Cut(stringValue(row["MemUsage"]), "/")
			bytes, ok := dockerMemoryBytes(strings.TrimSpace(raw))
			if !ok {
				return errors.New("APPLICATION_CAPACITY_QUERY_FAILED")
			}
			used += bytes
			count++
		}
		required[stringValue(candidate["serverId"])] += generationMemoryRequired(used, count, int(numberOrDefault(candidate["replicas"], 1)))
	}
	for serverID, bytes := range required {
		peer, err := r.containerPeer(ctx, state, serverID)
		if err != nil {
			return err
		}
		raw, err := peer.call(ctx, "awk '/^MemAvailable:/ { print $2 * 1024 }' /proc/meminfo", nil, "APPLICATION_CAPACITY_QUERY_FAILED")
		_ = peer.client.Close()
		available, parseErr := strconv.ParseFloat(strings.TrimSpace(raw), 64)
		if err != nil || parseErr != nil || available <= 0 {
			return errors.New("APPLICATION_CAPACITY_QUERY_FAILED")
		}
		if available < bytes {
			return errors.New("APPLICATION_GENERATION_CAPACITY_REQUIRED")
		}
	}
	return nil
}
func dockerMemoryBytes(value string) (float64, bool) {
	for _, unit := range []struct {
		name   string
		factor float64
	}{{"GiB", 1 << 30}, {"MiB", 1 << 20}, {"KiB", 1 << 10}, {"GB", 1e9}, {"MB", 1e6}, {"kB", 1e3}, {"B", 1}} {
		if number, ok := strings.CutSuffix(value, unit.name); ok {
			v, err := strconv.ParseFloat(strings.TrimSpace(number), 64)
			return v * unit.factor, err == nil && v >= 0
		}
	}
	return 0, false
}
