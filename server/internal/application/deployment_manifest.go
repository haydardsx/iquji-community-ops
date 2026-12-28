package application

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"reflect"
	"regexp"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const deploymentLabel = "iquops.deployment.v1"
const maxDeploymentManifest = 48 * 1024

var deploymentRevisionPattern = regexp.MustCompile("^[0-9a-f]{24}$")
var privateVariableName = regexp.MustCompile("(?i)(password|passwd|secret|token|api_?key|private_?key|authorization|signature)$")

func manifestContentRevision(raw string) string {
	digest := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(digest[:12])
}
func deploymentID(value string) bool {
	return len(value) <= 160 && applicationResourceName.MatchString(value)
}
func deploymentName(value string) bool {
	return strings.TrimSpace(value) != "" && len(value) <= 240 && !strings.ContainsAny(value, "\x00\n\r")
}
func remoteDeploymentServerID(server domain.Object) string {
	metrics := serverRuntimeMetrics(server)
	if remote := stringValue(metrics["swarmRemoteServerId"]); deploymentID(remote) && metrics["swarmVerificationStatus"] == "verified" {
		return remote
	}
	return stringValue(server["id"])
}

func pickDeploymentFields(src domain.Object, keys ...string) domain.Object {
	dst := domain.Object{}
	for _, key := range keys {
		if v, ok := src[key]; ok {
			dst[key] = v
		}
	}
	return dst
}

func deploymentConfigSnapshot(state domain.State, config domain.Object) (domain.Object, []string) {
	config = domain.CloneObjectWithoutUserReferences(config)
	missing := []string{}
	result := pickDeploymentFields(config, "releaseStrategy", "readiness", "coexistenceConfirmed")
	if kind := stringValue(config["runtimeKind"]); kind != "" {
		result["runtimeKind"] = kind
	}
	if kind := stringValue(config["sourceKind"]); kind != "" {
		result["sourceKind"] = kind
	}
	remap := func(id string) string {
		if s := findObject(state.Servers, id); s != nil {
			return remoteDeploymentServerID(s)
		}
		return id
	}
	for _, key := range []string{"deploymentManagerServerId", "buildServerId"} {
		if v := stringValue(config[key]); v != "" {
			result[key] = remap(v)
		}
	}
	source := objectMapFromAny(config["sourceConfig"])
	portableSource := pickDeploymentFields(source, "provider", "repositoryUrl", "ref", "refType", "jenkinsfilePath", "sourcePath", "registryMirrorUrl", "image", "packageName", "version", "baseImage", "command", "shellEntrypoint")
	if stringValue(source["authSecretRef"]) != "" {
		missing = append(missing, "sourceConfig.authSecretRef")
	}
	result["sourceConfig"] = portableSource
	swarm := objectMapFromAny(config["swarmRuntime"])
	portableSwarm := pickDeploymentFields(swarm, "overlayNetwork", "replicas", "updateConfig", "rollbackConfig")
	container := objectMapFromAny(config["containerConfig"])
	portableContainer := pickDeploymentFields(container, "command", "shellEntrypoint", "initializeCommand", "healthCommand", "logCommand")
	services := []domain.Object{}
	for _, s := range objectSlice(config["services"]) {
		service := pickDeploymentFields(s, "slotKey", "serviceName")
		if id := stringValue(s["serverId"]); id != "" {
			service["serverId"] = remap(id)
		}
		services = append(services, service)
	}
	result["services"] = services
	for key, allowed := range map[string][]string{"ports": {"name", "protocol", "targetPort", "publishedPort"}, "volumes": {"name", "target"}} {
		if _, ok := container[key]; ok {
			rows := []domain.Object{}
			for _, v := range objectSlice(container[key]) {
				rows = append(rows, pickDeploymentFields(v, allowed...))
			}
			portableContainer[key] = rows
		}
	}
	for _, key := range []string{"updateConfig", "rollbackConfig"} {
		if raw, ok := swarm[key]; ok {
			portableSwarm[key] = pickDeploymentFields(objectMapFromAny(raw), "parallelism", "order", "failureAction")
		}
	}
	result["containerConfig"] = portableContainer
	if configuredRuntimeKind(config) == runtimeKindSwarm {
		result["swarmRuntime"] = portableSwarm
	}
	for _, commands := range []struct {
		obj    domain.Object
		prefix string
		fields []string
	}{{portableSource, "sourceConfig", []string{"command"}}, {portableContainer, "containerConfig", []string{"command", "initializeCommand", "healthCommand", "logCommand"}}} {
		for _, k := range commands.fields {
			if args, ok := stringArguments(commands.obj[k]); ok {
				for _, arg := range args {
					if domain.RedactLogText(arg, nil) != arg {
						delete(commands.obj, k)
						if k == "command" {
							delete(commands.obj, "shellEntrypoint")
						}
						missing = append(missing, commands.prefix+"."+k)
						break
					}
				}
			}
		}
	}
	for _, group := range []string{"environmentVariables", "outputVariables"} {
		vars := []domain.Object{}
		for _, v := range objectSlice(config[group]) {
			variable := pickDeploymentFields(v, "id", "key", "stage", "scope", "isRequired", "serviceSlotKey", "valueSource", "visibility", "variableKey", "variableStage", "portName", "endpointMode", "outputId", "outputApplicationId", "routeId")
			key := stringValue(v["key"])
			switch stringValue(v["valueSource"]) {
			case "secret_ref":
				missing = append(missing, group+"."+key)
			case "plain_text", "manual", "":
				if val, ok := v["plainValue"].(string); ok {
					if privateVariableName.MatchString(key) || domain.RedactLogText(val, nil) != val {
						missing = append(missing, group+"."+key)
					} else {
						variable["plainValue"] = val
					}
				}
			}
			vars = append(vars, variable)
		}
		result[group] = vars
	}
	if sync := registrySyncConfig(config); sync["enabled"] == true {
		public := pickDeploymentFields(sync, "enabled", "imageRepository", "registryUsername")
		if stringValue(sync["registrySecretRef"]) != "" {
			missing = append(missing, "deliveryConfig.registrySync.registrySecretRef")
		}
		result["deliveryConfig"] = domain.Object{"registrySync": public}
	}
	return result, missing
}

func buildDeploymentManifest(state domain.State, app, config domain.Object) domain.Object {
	cfg, missing := deploymentConfigSnapshot(state, config)
	projectID := stringValue(app["projectId"])
	project := findObject(state.Projects, projectID)
	return domain.Object{"version": 1, "applicationId": app["id"], "applicationName": firstNonEmptyString(stringValue(app["name"]), stringValue(app["id"])), "parentApplicationId": firstNonEmptyString(stringValue(app["parentApplicationId"]), stringValue(app["id"])), "deploymentName": firstNonEmptyString(stringValue(app["deploymentName"]), "default"), "projectId": projectID, "projectName": firstNonEmptyString(stringValue(project["name"]), projectID), "config": cfg, "missingBindings": missing, "deploymentManagerServerId": cfg["deploymentManagerServerId"]}
}

func encodedDeploymentManifest(manifest domain.Object) (string, error) {
	data, err := json.Marshal(manifest)
	if err != nil || len(data) > maxDeploymentManifest {
		return "", errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	return string(data), nil
}
func decodeDeploymentManifest(raw, appID string) (domain.Object, error) {
	var doc domain.Object
	if len(raw) > maxDeploymentManifest || json.Unmarshal([]byte(raw), &doc) != nil || doc["applicationId"] != appID || !deploymentID(appID) || numberValue(doc["version"]) != 1 || !deploymentID(stringValue(doc["projectId"])) || !deploymentName(stringValue(doc["projectName"])) || !deploymentName(stringValue(doc["applicationName"])) || !objectOnlyContainsKeys(doc, "version", "applicationId", "applicationName", "projectId", "projectName", "config", "missingBindings", "deploymentManagerServerId", "claimedServiceVersions", "parentApplicationId", "deploymentName") {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	if parent := stringValue(doc["parentApplicationId"]); parent != "" && !deploymentID(parent) {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	if name := stringValue(doc["deploymentName"]); name != "" && !deploymentName(name) {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	cfg := objectMapFromAny(doc["config"])
	safe, _ := deploymentConfigSnapshot(domain.State{}, cfg)
	// 入站清单也按同一白名单裁剪，远端不能附带凭据字段或覆盖本地业务 ID。
	// 子结构中的未知字段也拒绝，不能从部署元数据带回 Env、凭据正文或本地秘密引用。
	if !sameManifestFields(cfg, safe) {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	if err := validateRuntimeKind(safe); err != nil {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	if err := validateContainerRuntime(deploymentRuntime(safe)); err != nil {
		return nil, err
	}
	if mgr := stringValue(doc["deploymentManagerServerId"]); mgr != "" && !deploymentID(mgr) {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	if doc["deploymentManagerServerId"] != safe["deploymentManagerServerId"] {
		return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
	}
	for _, v := range objectStringSlice(doc["missingBindings"]) {
		if len(v) > 260 || !regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_.-]*$`).MatchString(v) {
			return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
		}
	}
	src := objectMapFromAny(safe["sourceConfig"])
	if stringValue(src["provider"]) != "" {
		testSource := cloneObject(src)
		if slices.Contains(objectStringSlice(doc["missingBindings"]), "sourceConfig.command") {
			testSource["command"] = []string{"true"}
		}
		if _, err := validateApplicationSourceConfig(testSource); err != nil {
			return nil, err
		}
	}
	for _, group := range []string{"environmentVariables", "outputVariables"} {
		for _, v := range objectSlice(safe[group]) {
			if !applicationVariableName.MatchString(stringValue(v["key"])) {
				return nil, errors.New("DEPLOYMENT_MANIFEST_INVALID")
			}
		}
	}
	doc["config"] = safe
	return doc, nil
}

func sameManifestFields(original, normalized domain.Object) bool {
	a, _ := json.Marshal(original)
	b, _ := json.Marshal(normalized)
	var l, r any
	_ = json.Unmarshal(a, &l)
	_ = json.Unmarshal(b, &r)
	return reflect.DeepEqual(l, r)
}
func checkDeploymentPredecessor(existing domain.Object, plan domain.Object, next string) error {
	labels := objectMapFromAny(objectMapFromAny(existing["Spec"])["Labels"])
	expected := stringValue(plan["deploymentPredecessor"])
	if stringValue(labels[deploymentLabel]) == "" {
		if ver := numberValue(objectMapFromAny(plan["claimedServiceVersions"])[stringValue(existing["ID"])]); ver > 0 && ver == numberValue(objectMapFromAny(existing["Version"])["Index"]) {
			return nil
		}
	}
	raw := stringValue(labels[deploymentLabel])
	if raw == next {
		return nil
	}
	current := ""
	if raw != "" {
		current = manifestContentRevision(raw)
	}
	if current != expected && !containsString(objectStringSlice(plan["deploymentPredecessorRevisions"]), current) {
		return errors.New("DEPLOYMENT_MANIFEST_CONFLICT")
	}
	return nil
}
