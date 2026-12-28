package application

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func legacyDeploymentConfig(candidate domain.Object) domain.Object {
	manager := stringValue(candidate["deploymentManagerServerId"])
	services, ports, volumes := []domain.Object{}, []domain.Object{}, []domain.Object{}
	seenPorts, seenVolumes := map[string]bool{}, map[string]bool{}
	replicas := domain.Object{}
	swarm := domain.Object{"replicas": replicas}
	for _, actual := range objectSlice(candidate["services"]) {
		svc := pickDeploymentFields(actual, "slotKey", "serviceName", "serverId")
		replicas[stringValue(svc["slotKey"])] = firstNonNil(actual["replicas"], 1)
		services = append(services, svc)
		if network := stringValue(actual["network"]); network != "" {
			swarm["overlayNetwork"] = network
		}
		for _, p := range objectSlice(actual["ports"]) {
			name := stringValue(p["name"])
			if !seenPorts[name] {
				port := pickDeploymentFields(p, "name", "protocol", "publishedPort")
				port["targetPort"] = p["containerPort"]
				ports = append(ports, port)
				seenPorts[name] = true
			}
		}
		for _, v := range objectSlice(actual["volumes"]) {
			name := stringValue(v["name"])
			if !seenVolumes[name] {
				volumes = append(volumes, pickDeploymentFields(v, "name", "target"))
				seenVolumes[name] = true
			}
		}
	}
	return domain.Object{"runtimeKind": runtimeKindSwarm, "deploymentManagerServerId": manager, "services": services, "containerConfig": domain.Object{"ports": ports, "volumes": volumes}, "swarmRuntime": swarm}
}

func legacyClaimVersions(services []domain.Object) (domain.Object, error) {
	if len(services) == 0 {
		return nil, errors.New("DEPLOYMENT_ADOPTION_UNAVAILABLE")
	}
	versions := domain.Object{}
	for _, service := range services {
		id := stringValue(service["serviceId"])
		if !deploymentID(id) || numberValue(service["version"]) <= 0 || versions[id] != nil {
			return nil, errors.New("DEPLOYMENT_SERVICE_UNSUPPORTED")
		}
		versions[id] = service["version"]
	}
	return versions, nil
}

func claimRemoteDeployment(ctx context.Context, client *ssh.Client, state domain.State, inventory, actual domain.Object, projectID, projectName, appName string, expected *string) error {
	if !deploymentID(projectID) || !deploymentName(projectName) || !deploymentName(appName) {
		return errors.New("DEPLOYMENT_ADOPTION_INVALID")
	}
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	appID := stringValue(actual["applicationId"])
	app := domain.Object{"id": appID, "projectId": projectID, "name": appName}
	cfg := legacyDeploymentConfig(actual)
	missingSource := true
	if saved := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", appID); saved != nil {
		existing := findObject(state.Applications, appID)
		if existing != nil && existing["projectId"] == projectID && stringValue(deployedLocation(existing)["deploymentClusterId"]) == stringValue(inventory["clusterId"]) {
			cfg = saved
			missingSource = false
		}
	}
	manifest := buildDeploymentManifest(state, app, cfg)
	manifest["projectName"] = projectName
	if missingSource {
		manifest["missingBindings"] = []string{"sourceConfig", "environmentVariables"}
	}
	// 在一个服务上用一次 CAS 认领整个应用，避免进程中断时多个槽位只写入一半。
	observed := objectSlice(actual["services"])
	versions, err := legacyClaimVersions(observed)
	if err != nil {
		return err
	}
	sort.Slice(observed, func(i, j int) bool {
		return stringValue(observed[i]["serviceId"]) < stringValue(observed[j]["serviceId"])
	})
	manifest["claimedServiceVersions"] = versions
	encoded, err := encodedDeploymentManifest(manifest)
	if err != nil {
		return err
	}
	// 归属标记写入前使用回读时相同的校验，避免留下当前版本无法识别的服务。
	if _, err := decodeDeploymentManifest(encoded, appID); err != nil {
		return err
	}
	*expected = manifestContentRevision(encoded)
	{
		svc := observed[0]
		id, ver := stringValue(svc["serviceId"]), numberValue(svc["version"])
		// 修改前按 Engine 的服务版本校验。完整 Spec 仅在远端管道中流转，容器环境不会回传桌面。
		url := "http://localhost/services/" + id + "/update?version=" + strconv.Itoa(ver)
		command := "set -eu; current=$(docker service inspect --format '{{.Version.Index}}' " + shellQuote(id) + "); test \"$current\" = " + strconv.Itoa(ver) + "; docker service inspect --format '{{json .Spec}}' " + shellQuote(id) + " | python3 -c " + shellQuote("import json,sys; s=json.load(sys.stdin); assert s['Labels'].get('iquops.owner')=='iquops' and s['Labels'].get('iquops.application-id')==sys.argv[1]; s['Labels'][sys.argv[2]]=sys.argv[3]; json.dump(s,sys.stdout)") + " " + shellQuote(appID) + " " + shellQuote(deploymentLabel) + " " + shellQuote(encoded) + " | curl --fail --silent --show-error --max-time 20 --unix-socket /var/run/docker.sock -H 'Content-Type: application/json' --data-binary @- " + shellQuote(url) + " >/dev/null"
		if _, err := remoteOutput(ctx, client, command); err != nil {
			return errors.New("DEPLOYMENT_ADOPTION_WRITE_FAILED")
		}
	}
	return nil
}
func deploymentPlanLabel(plan domain.Object) string { return stringValue(plan["deploymentManifest"]) }

func knownDeploymentPredecessorRevisions(state domain.State, appID string) []string {
	revisions := []string{}
	seen := map[string]bool{}
	add := func(revision string) {
		if deploymentRevisionPattern.MatchString(revision) && !seen[revision] {
			seen[revision] = true
			revisions = append(revisions, revision)
		}
	}
	if app := findObject(state.Applications, appID); app != nil {
		add(stringValue(app["discoveryRevision"]))
	}
	for _, prior := range state.ReleasePlans {
		if prior["applicationId"] != appID || !releasePlanTerminal(prior) {
			continue
		}
		raw := deploymentPlanLabel(prior)
		if raw == "" {
			continue
		}
		if _, err := decodeDeploymentManifest(raw, appID); err != nil {
			continue
		}
		add(manifestContentRevision(raw))
	}
	return revisions
}

func rememberDeploymentRevision(state *domain.State, plan domain.Object) {
	raw := deploymentPlanLabel(plan)
	if raw == "" {
		return
	}
	app := findObject(state.Applications, stringValue(plan["applicationId"]))
	if app == nil {
		return
	}
	rememberMaintenanceGeneration(app, plan)
	app["discoveryRevision"] = manifestContentRevision(raw)
	if cfg := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(app["id"])); cfg != nil && discoveryConfigDigest(cfg) == stringValue(plan["deploymentConfigDigest"]) {
		app["discoveryConfigDigest"] = discoveryConfigDigest(cfg)
	}
}

func registerDeploymentPlan(state domain.State, plan, app, cfg domain.Object) error {
	manifest := buildDeploymentManifest(state, app, cfg)
	encoded, err := encodedDeploymentManifest(manifest)
	if err != nil {
		return err
	}
	plan["deploymentManifest"] = encoded
	for _, scan := range state.DeploymentDiscoveries {
		if scan["clusterId"] != plan["deploymentClusterId"] {
			continue
		}
		previous := findObjectBy(objectSlice(scan["applications"]), "applicationId", stringValue(app["id"]))
		if previous != nil && previous["revision"] == app["discoveryRevision"] {
			plan["claimedServiceVersions"] = previous["claimedServiceVersions"]
			break
		}
	}
	plan["deploymentPredecessor"] = strings.TrimSpace(stringValue(app["discoveryRevision"]))
	plan["deploymentPredecessorRevisions"] = knownDeploymentPredecessorRevisions(state, stringValue(app["id"]))
	saved := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(app["id"]))
	plan["deploymentConfigDigest"] = discoveryConfigDigest(saved)
	return nil
}
