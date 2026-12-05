package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func (r *Runtime) deploymentConnection(ctx context.Context, id string) (*ssh.Client, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	s := findObject(state.Servers, id)
	if s == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	key, ok := r.serverSSHSecretMaterial(ctx, state, s)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	return r.openTerminalSSH(ctx, s, key)
}

func (r *Runtime) ReadServerDeployments(ctx context.Context, id string) (domain.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	client, err := r.deploymentConnection(ctx, id)
	if err != nil {
		return nil, err
	}
	defer client.Close()
	report, err := readDeploymentInventory(ctx, client)
	if err != nil || report["status"] != "complete" {
		return report, err
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	owner := findObject(state.Servers, id)
	if owner == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	defer delete(report, "inventoryServices")
	apps := objectSlice(report["applications"])
	remoteID := stringValue(report["remoteServerId"])
	r.observeDeploymentCertificates(ctx, client, apps, remoteID)
	nodes := deploymentNodeMap(&state, owner, report)
	wanted := map[string][]domain.Object{}
	for _, app := range apps {
		cfg := objectMapFromAny(app["config"])
		gateway := stringValue(cfg["gatewayServerId"])
		if gateway != "" && gateway != remoteID {
			wanted[gateway] = append(wanted[gateway], app)
			app["routeStatus"] = "gateway_required"
		}
	}
	for gateway, items := range wanted {
		local := nodes[gateway]
		if local == "" {
			continue
		}
		peer, e := r.deploymentConnection(ctx, local)
		if e != nil {
			continue
		}
		observed, e := readRemoteSwarmStatus(ctx, peer, "")
		expected := findObjectBy(objectSlice(report["nodes"]), "serverId", gateway)
		if e == nil && observed.Active && observed.NodeID == expected["nodeId"] && observed.ClusterID == report["clusterId"] {
			if status, metadata, gatewayErr := discoverInventoryGateway(ctx, peer); gatewayErr == nil && metadata != nil {
				metadata["serverId"] = gateway
				report["gatewayInstances"] = append(objectSlice(report["gatewayInstances"]), metadata)
				recovered := groupGatewayDeployments(objectSlice(report["inventoryServices"]), objectSlice(report["nodes"]), remoteID, status)
				for _, item := range items {
					if next := findObjectBy(recovered, "applicationId", stringValue(item["applicationId"])); next != nil && len(objectMapFromAny(next["deploymentGenerations"])) > 0 {
						for key := range item {
							delete(item, key)
						}
						for key, value := range next {
							item[key] = value
						}
					}
				}
			}
			if e = readInventoryRoutes(ctx, peer, items, gateway); e == nil {
				r.observeDeploymentCertificates(ctx, peer, items, gateway)
				for _, item := range items {
					item["routeStatus"] = "complete"
				}
			}
		}
		_ = peer.Close()
	}
	return report, nil
}

func inventoryCommand(ctx context.Context, client sshSessionClient, cmd string, limit int) (string, error) {
	// 限制远端标准输出，错误仅返回稳定诊断。
	output, err := remoteOutput(ctx, client, fmt.Sprintf("( %s ) 2>/dev/null | head -c %d", cmd, limit+1))
	if err != nil || len(output) > limit || !strings.HasSuffix(output, "__IQUOPS_OK__") {
		return "", errors.New("DEPLOYMENT_INVENTORY_INCOMPLETE")
	}
	return strings.TrimSpace(strings.TrimSuffix(output, "__IQUOPS_OK__")), nil
}
func inventoryRows(ctx context.Context, client sshSessionClient, cmd string, limit int) ([]domain.Object, error) {
	output, err := inventoryCommand(ctx, client, cmd+" && printf '\\n__IQUOPS_OK__'", limit)
	if err != nil {
		return nil, err
	}
	rows := []domain.Object{}
	if output != "" {
		for _, line := range strings.Split(output, "\n") {
			var row domain.Object
			if json.Unmarshal([]byte(line), &row) != nil {
				return nil, errors.New("DEPLOYMENT_INVENTORY_INVALID")
			}
			rows = append(rows, row)
		}
	}
	return rows, nil
}

const inventoryNodesFormat = `{"nodeId":{{json .ID}},"serverId":{{json (index .Spec.Labels "iquops.server-id")}}}`
const inventoryServiceFormat = `{"serviceId":{{json .ID}},"serviceName":{{json .Spec.Name}},"version":{{json .Version.Index}},"owner":{{json (index .Spec.Labels "iquops.owner")}},"applicationId":{{json (index .Spec.Labels "iquops.application-id")}},"slotKey":{{json (index .Spec.Labels "iquops.service-slot")}},"logicalServiceName":{{json (index .Spec.Labels "iquops.logical-service")}},"releasePlanId":{{json (index .Spec.Labels "iquops.release-plan")}},"manifest":{{json (index .Spec.Labels "iquops.deployment.v1")}},"network":{{json (index .Spec.Labels "traefik.swarm.network")}},"image":{{json .Spec.TaskTemplate.ContainerSpec.Image}},"mode":{{json .Spec.Mode}},"placement":{{json .Spec.TaskTemplate.Placement}},"endpoint":{{json .Endpoint.Spec}},"portLabels":{ {{range $key,$value := .Spec.Labels}}{{if eq (printf "%.12s" $key) "iquops.port."}}{{json $key}}:{{json $value}},{{end}}{{end}}"end":""},"mounts":[{{range .Spec.TaskTemplate.ContainerSpec.Mounts}}{"type":{{json .Type}},"source":{{json .Source}},"target":{{json .Target}}},{{end}}null]}`

func inventoryInspect(kind, filter, format string) string {
	return "ids=$(docker " + kind + " ls -q " + filter + ") && if [ -n \"$ids\" ]; then docker " + kind + " inspect --format " + shellQuote(format) + " $ids; fi"
}
func readDeploymentInventory(ctx context.Context, client *ssh.Client) (domain.Object, error) {
	status, err := readRemoteSwarmStatus(ctx, client, "")
	if err != nil {
		return nil, errors.New("DEPLOYMENT_INVENTORY_UNAVAILABLE")
	}
	result := domain.Object{"applications": []domain.Object{}, "nodes": []domain.Object{}, "role": status.Role, "nodeId": status.NodeID, "clusterId": status.ClusterID, "status": "manager_required"}
	if !status.Active {
		result["status"] = "swarm_inactive"
		return result, nil
	}
	if status.Role != "manager" || !status.ControlAvailable {
		rows, err := inventoryRows(ctx, client, `docker ps --filter label=com.docker.swarm.service.id --format '{"serviceId":{{json (.Label "com.docker.swarm.service.id")}},"serviceName":{{json (.Label "com.docker.swarm.service.name")}},"image":{{json .Image}},"status":{{json .State}}}'`, 256<<10)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			row["nodeId"] = status.NodeID
		}
		result["localServices"] = rows
		return result, nil
	}
	if !deploymentID(status.ClusterID) || !deploymentID(status.NodeID) {
		return nil, errors.New("SWARM_CLUSTER_UNVERIFIED")
	}
	nodes, err := inventoryRows(ctx, client, inventoryInspect("node", "", inventoryNodesFormat), 1<<18)
	if err != nil {
		return nil, err
	}
	result["nodes"] = nodes
	result["remoteServerId"] = stringValue(findObjectBy(nodes, "nodeId", status.NodeID)["serverId"])
	rows, err := inventoryRows(ctx, client, inventoryInspect("service", "--filter label=iquops.owner=iquops --filter label=iquops.application-id", inventoryServiceFormat), 4<<20)
	if err != nil {
		return nil, err
	}
	gatewayState, metadata, gatewayErr := discoverInventoryGateway(ctx, client)
	if gatewayErr != nil {
		return nil, gatewayErr
	}
	if metadata != nil {
		metadata["serverId"] = result["remoteServerId"]
		result["gatewayInstances"] = []domain.Object{metadata}
	}
	apps := groupGatewayDeployments(rows, nodes, stringValue(result["remoteServerId"]), gatewayState)
	if err := readInventoryRoutes(ctx, client, apps, stringValue(result["remoteServerId"])); err != nil {
		return nil, err
	}
	for _, app := range apps {
		if stringValue(app["revision"]) == "" {
			app["revision"] = routeRevision(domain.Object{"services": app["services"], "routes": app["routes"], "clusterId": status.ClusterID})
		}
	}
	result["applications"], result["status"] = apps, "complete"
	result["inventoryServices"] = rows
	return result, nil
}

func groupDeployments(rows, nodes []domain.Object, manager string) []domain.Object {
	groups := map[string]domain.Object{}
	first := map[string]string{}
	sort.Slice(rows, func(i, j int) bool { return stringValue(rows[i]["serviceId"]) < stringValue(rows[j]["serviceId"]) })
	for _, row := range rows {
		appID := stringValue(row["applicationId"])
		if row["owner"] != "iquops" || !deploymentID(appID) {
			continue
		}
		cand := groups[appID]
		if cand == nil {
			cand = domain.Object{"applicationId": appID, "deploymentManagerServerId": manager, "services": []domain.Object{}, "routes": []domain.Object{}}
			groups[appID] = cand
		}
		raw := stringValue(row["manifest"])
		if prev, seen := first[appID]; seen && raw != "" && prev != raw {
			cand["conflict"] = "DEPLOYMENT_MANIFEST_CONFLICT"
		}
		if _, seen := first[appID]; !seen && raw != "" {
			first[appID] = raw
			if raw != "" {
				doc, err := decodeDeploymentManifest(raw, appID)
				if err != nil {
					cand["conflict"] = "DEPLOYMENT_MANIFEST_INVALID"
				} else {
					for k, v := range doc {
						if k != "version" {
							cand[k] = v
						}
					}
					cand["revision"] = manifestContentRevision(raw)
				}
			}
		}
		service := pickDeploymentFields(row, "serviceId", "serviceName", "logicalServiceName", "releasePlanId", "slotKey", "version", "image", "network")
		rep, ok := objectMapFromAny(row["mode"])["Replicated"]
		if !ok || !deploymentID(stringValue(row["serviceName"])) || !deploymentID(stringValue(row["slotKey"])) {
			cand["conflict"] = "DEPLOYMENT_SERVICE_UNSUPPORTED"
		}
		service["replicas"] = objectMapFromAny(rep)["Replicas"]
		for _, c := range objectStringSlice(objectMapFromAny(row["placement"])["Constraints"]) {
			node, ok := strings.CutPrefix(c, "node.id==")
			if ok {
				service["nodeId"] = node
				service["serverId"] = findObjectBy(nodes, "nodeId", node)["serverId"]
			}
		}
		service["ports"] = observedServicePorts(objectMapFromAny(row["portLabels"]), objectMapFromAny(row["endpoint"]))
		volumes := []domain.Object{}
		for _, v := range objectSlice(row["mounts"]) {
			if len(v) == 0 {
				continue
			}
			src := stringValue(v["source"])
			name, owned := strings.CutPrefix(src, physicalVolumeName(appID, ""))
			if v["type"] != "volume" || !owned || !portName.MatchString(name) {
				cand["conflict"] = "APPLICATION_VOLUME_OWNERSHIP_MISMATCH"
				continue
			}
			volumes = append(volumes, domain.Object{"source": src, "name": name, "target": v["target"]})
		}
		service["volumes"] = volumes
		cand["services"] = append(objectSlice(cand["services"]), service)
	}
	apps := make([]domain.Object, 0, len(groups))
	for _, v := range groups {
		raw := first[stringValue(v["applicationId"])]
		if raw != "" {
			credit := objectMapFromAny(v["claimedServiceVersions"])
			for _, row := range rows {
				if row["applicationId"] == v["applicationId"] && stringValue(row["manifest"]) == "" && numberValue(credit[stringValue(row["serviceId"])]) != numberValue(row["version"]) {
					v["conflict"] = "DEPLOYMENT_MANIFEST_CONFLICT"
				}
			}

		}
		apps = append(apps, v)
	}
	sort.Slice(apps, func(i, j int) bool {
		return stringValue(apps[i]["applicationId"]) < stringValue(apps[j]["applicationId"])
	})
	return apps
}
