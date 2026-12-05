package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"time"
)

// EnableDockerDiscovery 仅供内置受管协调器使用；RPC 不提供任意 Docker 代理能力。
func (e *TinySLB) EnableDockerDiscovery(socket string) {
	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
	e.discover = func(ctx context.Context, app string, source BackendSource) ([]BackendTarget, error) {
		return discoverDockerTasks(ctx, client, app, source)
	}
}
func runtimeTargetKey(route RouteSpec) string {
	return tupleKey(route.ApplicationID, route.ID, route.Revision)
}
func effectiveTargets(s Snapshot, r RouteSpec) []BackendTarget {
	if targets, ok := s.RuntimeTargets[runtimeTargetKey(r)]; ok {
		return targets
	}
	return r.Targets
}
func (e *TinySLB) discoverTargets(ctx context.Context, state Snapshot) map[string][]BackendTarget {
	result := map[string][]BackendTarget{}
	if e.discover == nil {
		return result
	}
	for _, route := range state.Routes {
		if len(route.Sources) == 0 {
			continue
		}
		targets := []BackendTarget{}
		valid := true
		for _, source := range route.Sources {
			found, err := e.discover(ctx, route.ApplicationID, source)
			if err != nil {
				valid = false
				break
			}
			targets = append(targets, found...)
		}
		if valid {
			sort.Slice(targets, func(i, j int) bool { return targets[i].ID < targets[j].ID })
			result[runtimeTargetKey(route)] = targets
		}
	}
	return result
}
func dockerRead(ctx context.Context, client *http.Client, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://docker"+path, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return errors.New("GATEWAY_DISCOVERY_UNAVAILABLE")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return errors.New("GATEWAY_DISCOVERY_UNAVAILABLE")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil || json.Unmarshal(data, out) != nil {
		return errors.New("GATEWAY_DISCOVERY_INVALID")
	}
	return nil
}
func discoverDockerTasks(ctx context.Context, client *http.Client, app string, source BackendSource) ([]BackendTarget, error) {
	var service struct {
		ID   string
		Spec struct {
			Labels       map[string]string
			Mode         struct{ Replicated struct{ Replicas int } }
			TaskTemplate struct{ Networks []struct{ Target string } }
		}
	}
	if err := dockerRead(ctx, client, "/services/"+url.PathEscape(source.ServiceID), &service); err != nil {
		return nil, err
	}
	labels := service.Spec.Labels
	owned := labels["iquops.application-id"] == app && labels["iquops.service-slot"] == source.SlotKey
	if source.Component == "frps" {
		owned = labels["iquops.component"] == "frps" && labels["iquops.tunnelRunId"] == source.OwnerID
	}
	if service.ID != source.ServiceID || labels["iquops.owner"] != "iquops" || !owned {
		return nil, errors.New("GATEWAY_DISCOVERY_OWNERSHIP_MISMATCH")
	}
	// 自动缩容会提前终止连接，因此已批准代际不得就地减少副本。
	if service.Spec.Mode.Replicated.Replicas < source.Replicas {
		return nil, errors.New("GATEWAY_DISCOVERY_GENERATION_REQUIRED")
	}
	attached := false
	for _, network := range service.Spec.TaskTemplate.Networks {
		attached = attached || network.Target == source.NetworkID
	}
	if !attached {
		return nil, errors.New("GATEWAY_DISCOVERY_NETWORK_MISMATCH")
	}
	filters, _ := json.Marshal(map[string][]string{"service": {source.ServiceID}, "desired-state": {"running"}})
	var tasks []struct {
		ID, ServiceID       string
		Status              struct{ State string }
		NetworksAttachments []struct {
			Network   struct{ ID string }
			Addresses []string
		}
	}
	if err := dockerRead(ctx, client, "/tasks?filters="+url.QueryEscape(string(filters)), &tasks); err != nil {
		return nil, err
	}
	targets := []BackendTarget{}
	for _, task := range tasks {
		if task.ServiceID != source.ServiceID {
			return nil, errors.New("GATEWAY_DISCOVERY_OWNERSHIP_MISMATCH")
		}
		if task.Status.State != "running" {
			continue
		}
		address := ""
		for _, attachment := range task.NetworksAttachments {
			if attachment.Network.ID != source.NetworkID {
				continue
			}
			for _, cidr := range attachment.Addresses {
				ip, _, err := net.ParseCIDR(cidr)
				if err == nil {
					address = ip.String()
					break
				}
			}
		}
		if address == "" {
			continue
		}
		targets = append(targets, BackendTarget{ID: task.ID, SlotKey: source.SlotKey, Generation: source.Generation, Address: address, Port: source.Port, Weight: source.Weight, State: "active", Health: source.Health})
	}
	return targets, nil
}
