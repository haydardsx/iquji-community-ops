package application

import (
	"context"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) observeDockerApplicationEndpoints(ctx context.Context, input ApplicationServiceInput, snapshot ApplicationRuntimeSnapshot) {
	requested := map[string]bool{}
	for _, output := range input.Outputs {
		if output["valueSource"] == "service_host" || output["valueSource"] == "service_port" {
			requested[stringValue(output["serviceSlotKey"])] = true
		}
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return
	}
	services := []*ApplicationServiceState{}
	for index := range snapshot.Services {
		service := &snapshot.Services[index]
		if (requested[service.ServiceSlotKey] || hasPublishedHTTP(service.Ports)) && service.RunningReplicas > 0 {
			services = append(services, service)
		}
	}
	if len(services) == 0 {
		return
	}
	peer, err := r.containerPeer(ctx, state, stringValue(input.Server["id"]))
	if err != nil {
		return
	}
	defer peer.client.Close()
	server := findObject(state.Servers, stringValue(input.Server["id"]))
	host := serverPublicHost(server)
	if host == "" {
		return
	}
	ports := []domain.Object{}
	var script strings.Builder
	for _, service := range services {
		for _, port := range service.Ports {
			if port["protocol"] != "http" && port["protocol"] != "tcp" {
				continue
			}
			published := int(numberValue(port["publishedPort"]))
			if published < 1 || published > 65535 {
				continue
			}
			index := len(ports)
			ports = append(ports, port)
			script.WriteString("elapsed=$(curl --silent --output /dev/null --write-out '%{time_connect}' --noproxy '*' --connect-timeout 1 --max-time 1 -- 'telnet://127.0.0.1:")
			script.WriteString(strconv.Itoa(published))
			script.WriteString("' </dev/null 2>/dev/null || true); if awk -v n=\"$elapsed\" 'BEGIN {exit !(n+0 > 0)}'; then echo ")
			script.WriteString(strconv.Itoa(index))
			script.WriteString("; fi\n")
		}
	}
	if len(ports) == 0 {
		return
	}
	verified, err := peer.call(ctx, script.String(), nil, "APPLICATION_ENDPOINT_PROBE_UNAVAILABLE")
	if err != nil {
		return
	}
	for _, line := range strings.Fields(verified) {
		index, err := strconv.Atoi(line)
		if err != nil || index < 0 || index >= len(ports) {
			continue
		}
		ports[index]["publishedVerified"] = true
		ports[index]["publishedHost"] = host
	}
}
