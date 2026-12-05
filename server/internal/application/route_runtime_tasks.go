package application

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func inspectGatewayTasks(ctx context.Context, client *ssh.Client, input RouteRuntimeInput, backend domain.Object, health gateway.HealthPolicy) ([]gateway.BackendTarget, error) {
	name := stringValue(backend["name"])
	ids, err := remoteOutput(ctx, client, "docker service ps --no-trunc --filter desired-state=running --format '{{.ID}}' "+shellQuote(name))
	if err != nil {
		return nil, errors.New("GATEWAY_TASK_DISCOVERY_FAILED")
	}
	list := strings.Fields(ids)
	if len(list) == 0 {
		return nil, errors.New("GATEWAY_TARGET_NOT_READY")
	}
	for _, id := range list {
		if !applicationResourceName.MatchString(id) {
			return nil, errors.New("GATEWAY_TASK_DISCOVERY_INVALID")
		}
	}
	data, err := remoteOutput(ctx, client, "docker inspect --type task "+shellQuotedWords(list))
	if err != nil {
		return nil, errors.New("GATEWAY_TASK_DISCOVERY_FAILED")
	}
	var tasks []domain.Object
	if json.Unmarshal([]byte(data), &tasks) != nil {
		return nil, errors.New("GATEWAY_TASK_DISCOVERY_INVALID")
	}
	service, err := routeInspectService(ctx, client, name)
	if err != nil {
		return nil, err
	}
	networkID, err := remoteOutput(ctx, client, "docker network inspect "+shellQuote(input.Network)+" --format '{{.Id}}'")
	if err != nil {
		return nil, err
	}
	replicas := int(numberValue(objectMapFromAny(objectMapFromAny(objectMapFromAny(service["Spec"])["Mode"])["Replicated"])["Replicas"]))
	if replicas < 1 || len(tasks) != replicas || len(list) != replicas {
		return nil, errors.New("GATEWAY_TARGET_NOT_READY")
	}
	backend["serviceId"] = service["ID"]
	backend["networkId"] = networkID
	backend["replicas"] = replicas
	targets := []gateway.BackendTarget{}
	for _, task := range tasks {
		if task["ServiceID"] != service["ID"] || objectMapFromAny(task["Status"])["State"] != "running" {
			return nil, errors.New("GATEWAY_TARGET_NOT_READY")
		}
		address := ""
		for _, attachment := range objectSlice(task["NetworksAttachments"]) {
			if objectMapFromAny(attachment["Network"])["ID"] != networkID {
				continue
			}
			for _, cidr := range objectStringSlice(attachment["Addresses"]) {
				ip, _, err := net.ParseCIDR(cidr)
				if err == nil {
					address = ip.String()
					break
				}
			}
		}
		if address == "" {
			return nil, errors.New("GATEWAY_TASK_NETWORK_MISMATCH")
		}
		targets = append(targets, gateway.BackendTarget{ID: stringValue(task["ID"]), SlotKey: stringValue(backend["slotKey"]), Generation: input.Generation, Address: address, Port: int(numberValue(backend["port"])), Weight: int(numberValue(backend["weight"])), State: "active", Health: health})
	}
	return targets, nil
}
