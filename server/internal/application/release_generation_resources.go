package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 预检、健康核验和清理均先按物理名称定位，再校验部署、槽位与发布归属。
type generationResource struct {
	id, releaseID    string
	mounted, running bool
}

func inspectGenerationResource(ctx context.Context, peer containerPeer, single bool, appID string, service domain.Object) (generationResource, error) {
	var result generationResource
	slot := stringValue(service["slotKey"])
	if single {
		container, err := inspectDockerNamedContainer(ctx, peer, dockerApplicationContainerName(appID, service))
		if err != nil || container == nil {
			return result, err
		}
		labels := objectMapFromAny(objectMapFromAny(container["Config"])["Labels"])
		if !dockerContainerOwnedBy(container, appID, slot) || labels["iquops.service-name"] != service["serviceName"] {
			return result, errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		result.id = stringValue(container["Id"])
		result.releaseID = dockerContainerReleasePlan(container)
		result.mounted = len(objectSlice(container["Mounts"])) > 0
		result.running = containerRunning(container)
	} else {
		found, err := inspectContainerService(ctx, peer, stringValue(service["serviceName"]), appID, slot)
		if err != nil || found == nil {
			return result, err
		}
		spec := objectMapFromAny(found["Spec"])
		template := objectMapFromAny(spec["TaskTemplate"])
		result.id = stringValue(found["ID"])
		result.releaseID = stringValue(objectMapFromAny(spec["Labels"])["iquops.release-plan"])
		result.mounted = len(objectSlice(objectMapFromAny(template["ContainerSpec"])["Mounts"])) > 0
	}
	if !applicationResourceName.MatchString(result.id) {
		return result, errors.New("APPLICATION_SERVICE_ID_INVALID")
	}
	if expected := stringValue(service["serviceId"]); expected != "" && result.id != expected {
		return result, errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
	}
	return result, nil
}

// 先核验整代，再按不可复用的资源 ID 删除。重试时允许已删除的服务不存在。
func cleanupGenerationResources(ctx context.Context, peer containerPeer, single bool, appID string, generation domain.Object) error {
	ids := []string{}
	for _, service := range objectSlice(generation["services"]) {
		found, err := inspectGenerationResource(ctx, peer, single, appID, service)
		if err != nil {
			return err
		}
		if found.id == "" {
			continue
		}
		if generation["id"] != "adopted" && found.releaseID != generation["id"] {
			return errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		ids = append(ids, found.id)
	}
	remove, inspect := "docker service rm ", "docker service inspect "
	if single {
		remove, inspect = "docker container rm --force ", "docker container inspect "
	}
	for _, id := range ids {
		if _, err := peer.call(ctx, remove+shellQuote(id), nil, "APPLICATION_GENERATION_CLEANUP_FAILED"); err != nil {
			return err
		}
	}
	for _, id := range ids {
		if _, err := peer.call(ctx, "if "+inspect+shellQuote(id)+" >/dev/null 2>&1; then exit 1; else docker info >/dev/null; fi", nil, "APPLICATION_GENERATION_CLEANUP_READBACK_FAILED"); err != nil {
			return err
		}
	}
	return nil
}
