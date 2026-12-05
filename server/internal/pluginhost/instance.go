package pluginhost

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"time"
)

// instanceStatus 只读取本实例的服务与任务，绝不转发调用方给出的 Docker 路径。
func (h *Host) instanceStatus(policy Policy) (Object, error) {
	serviceName, _ := policy.Resource["serviceName"].(string)
	if serviceName == "" {
		return nil, errors.New("PLUGIN_HOST_RESOURCE_UNAVAILABLE")
	}
	client := h.DockerClient
	if client == nil {
		transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", h.DockerSocket)
		}}
		defer transport.CloseIdleConnections()
		client = &http.Client{Transport: transport, Timeout: 5 * time.Second}
	}
	var service struct {
		ID   string `json:"ID"`
		Spec struct {
			Labels map[string]string `json:"Labels"`
			Name   string            `json:"Name"`
			Mode   struct {
				Replicated *struct {
					Replicas uint64 `json:"Replicas"`
				} `json:"Replicated"`
			} `json:"Mode"`
			TaskTemplate struct {
				ContainerSpec struct {
					Image string `json:"Image"`
				} `json:"ContainerSpec"`
			} `json:"TaskTemplate"`
		} `json:"Spec"`
	}
	if err := dockerRead(client, "/services/"+url.PathEscape(serviceName), &service); err != nil {
		return nil, err
	}
	if service.Spec.Labels["iquops.plugin-instance"] != policy.InstanceID || service.Spec.Labels["iquops.plugin-id"] != policy.PluginID {
		return nil, errors.New("PLUGIN_HOST_RESOURCE_OWNERSHIP_MISMATCH")
	}
	filters, _ := json.Marshal(map[string][]string{"service": {service.ID}})
	var tasks []struct {
		ID           string `json:"ID"`
		NodeID       string `json:"NodeID"`
		DesiredState string `json:"DesiredState"`
		Status       struct {
			State string `json:"State"`
		} `json:"Status"`
	}
	if err := dockerRead(client, "/tasks?filters="+url.QueryEscape(string(filters)), &tasks); err != nil {
		return nil, err
	}
	items := []Object{}
	for _, t := range tasks {
		items = append(items, Object{"id": t.ID, "nodeId": t.NodeID, "desiredState": t.DesiredState, "state": t.Status.State})
	}
	out := Object{}
	for k, v := range policy.Resource {
		out[k] = v
	}
	out["serviceId"] = service.ID
	out["image"] = service.Spec.TaskTemplate.ContainerSpec.Image
	out["tasks"] = items
	out["observedAt"] = time.Now().UTC().Format(time.RFC3339)
	if service.Spec.Mode.Replicated != nil {
		out["replicas"] = service.Spec.Mode.Replicated.Replicas
	}
	return out, nil
}
func dockerRead(client *http.Client, path string, out any) error {
	response, err := client.Get("http://docker" + path)
	if err != nil {
		return errors.New("PLUGIN_HOST_RESOURCE_UNAVAILABLE")
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 1<<20+1))
	if err != nil || len(raw) > 1<<20 || response.StatusCode != 200 || json.Unmarshal(raw, out) != nil {
		return errors.New("PLUGIN_HOST_RESOURCE_UNAVAILABLE")
	}
	return nil
}
