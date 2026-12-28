package application

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func validGenerationPorts(swarm domain.Object) bool {
	services := objectSlice(swarm["services"])
	if len(services) == 0 {
		return false
	}
	ports := configuredServicePorts(swarm)
	if len(ports) == 0 {
		return false
	}
	for _, port := range ports {
		if numberValue(port["publishedPort"]) > 0 || port["protocol"] != "http" || !integerInRange(port["targetPort"], 1, 65535) {
			return false
		}
	}
	return true
}

func readinessPorts(runtime domain.Object) []domain.Object {
	var ports []domain.Object
	for _, port := range configuredServicePorts(runtime) {
		if port["protocol"] == "http" && integerInRange(port["targetPort"], 1, 65535) {
			ports = append(ports, port)
		}
	}
	return ports
}

// 维护发布和双代发布逐个核对冻结的服务、发布归属及 HTTP 响应。
func (r *Runtime) verifyGeneration(ctx context.Context, state domain.State, plan domain.Object) error {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	snapshot := objectMapFromAny(plan["buildSnapshot"])
	runtime := deploymentRuntime(snapshot)
	if err := validateReleaseStrategy(runtime); err != nil {
		return err
	}
	services := objectSlice(runtime["services"])
	if len(services) == 0 || len(readinessPorts(runtime)) == 0 || generationRelease(runtime) && !validGenerationPorts(runtime) {
		return errors.New("APPLICATION_READINESS_INVALID")
	}
	generation := objectMapFromAny(plan["generation"])
	if generationRelease(runtime) != (len(generation) > 0) || len(generation) > 0 && routeRevision(services) != routeRevision(generation["services"]) {
		return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
	}
	managerID, appID := stringValue(plan["deploymentManagerServerId"]), stringValue(plan["applicationId"])
	manager, err := r.containerPeer(ctx, state, managerID)
	if err != nil {
		return err
	}
	defer manager.client.Close()
	single := configuredRuntimeKind(snapshot) == runtimeKindDocker
	for _, svc := range services {
		found, err := inspectGenerationResource(ctx, manager, single, appID, svc)
		if err != nil {
			return err
		}
		if found.id == "" || found.releaseID != plan["id"] {
			return errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		if single {
			if !found.running || svc["serverId"] != managerID {
				return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
			}
			if err := verifyHTTPReplicas(ctx, manager, found.id, dockerApplicationNetworkName(appID), 1, true, runtime); err != nil {
				return err
			}
			continue
		}
		node, err := r.containerPeer(ctx, state, stringValue(svc["serverId"]))
		if err != nil {
			return err
		}
		err = verifyGenerationReplicas(ctx, node, found.id, runtime, svc)
		_ = node.client.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func verifyGenerationReplicas(ctx context.Context, node containerPeer, serviceID string, runtime, svc domain.Object) error {
	network := firstNonEmptyString(stringValue(runtime["overlayNetwork"]), "iquops-public")
	return verifyHTTPReplicas(ctx, node, serviceID, network, int(numberOrDefault(svc["replicas"], 1)), false, runtime)
}

// 在每个副本自己的网络命名空间内访问桥接或覆盖网络地址，不依赖镜像中的工具。
func verifyHTTPReplicas(ctx context.Context, node containerPeer, id, network string, replicas int, single bool, runtime domain.Object) error {
	return checkHTTPReplicas(ctx, &applicationSSHRemote{client: node.client}, id, network, replicas, single, runtime, true)
}

// 发布时等待服务启动，运行状态查询只采样一次，不让一次慢响应耗尽其他服务的查询时间。
func checkHTTPReplicas(ctx context.Context, remote applicationServiceRemote, id, network string, replicas int, single bool, runtime domain.Object, waitForStart bool) error {
	ports := readinessPorts(runtime)
	if !applicationResourceName.MatchString(network) || !applicationResourceName.MatchString(id) || replicas < 1 || len(ports) == 0 || runtime["readiness"] == nil || validateReleaseStrategy(runtime) != nil {
		return errors.New("APPLICATION_READINESS_INVALID")
	}
	readiness := objectMapFromAny(runtime["readiness"])
	path := stringValue(readiness["path"])
	format := "{{.State.Pid}}|{{with index .NetworkSettings.Networks " + strconv.Quote(network) + "}}{{.IPAddress}}{{end}}"
	var script strings.Builder
	script.WriteString("set -eu\n")
	if single {
		fmt.Fprintf(&script, "set -- %s\n", shellQuote(id))
	} else {
		fmt.Fprintf(&script, "ids=$(docker ps -q --filter %s)\nset -- $ids\n[ \"$#\" -eq %d ]\n", shellQuote("label=com.docker.swarm.service.id="+id), replicas)
	}
	script.WriteString("for cid in \"$@\"; do\n")
	fmt.Fprintf(&script, "pair=$(docker inspect --format %s \"$cid\")\npid=${pair%%|*}\nip=${pair#*|}\n[ \"$pid\" -gt 0 ] && [ -n \"$ip\" ] || exit 1\n", shellQuote(format))
	timing := "--connect-timeout 1 --max-time 2"
	if waitForStart {
		timing = "--retry 5 --retry-delay 2 --retry-connrefused --connect-timeout 2 --max-time 5"
	}
	for _, port := range ports {
		fmt.Fprintf(&script, "nsenter -t \"$pid\" -n curl -q %s --silent --globoff --noproxy '*' --output /dev/null --write-out '%%{http_code}\\n' -- \"http://$ip:%d\"%s\n", timing, numberValue(port["targetPort"]), shellQuote(path))
	}
	script.WriteString("done")
	output, truncated, err := remote.Run(ctx, script.String(), 65536)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil || truncated {
		return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
	}
	codes := strings.Fields(output)
	if len(codes) != replicas*len(ports) {
		return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
	}
	allowed := map[int]bool{}
	switch values := readiness["statusCodes"].(type) {
	case []int:
		for _, code := range values {
			allowed[code] = true
		}
	case []any:
		for _, code := range values {
			allowed[numberValue(code)] = true
		}
	}
	for _, code := range codes {
		status, err := strconv.Atoi(code)
		if err != nil || !allowed[status] {
			return errors.New("APPLICATION_RELEASE_HEALTH_FAILED")
		}
	}
	return nil
}
