package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// PublishedPortUpdate 只修改公开端口，不替换来源、服务声明或网关关联。
type PublishedPortUpdate struct {
	PortName      string `json:"portName"`
	PublishedPort *int   `json:"publishedPort"`
}

type PublishedPortsPatch struct {
	ExpectedUpdatedAt string                `json:"expectedUpdatedAt"`
	Ports             []PublishedPortUpdate `json:"ports"`
}

func (r *Runtime) UpdateApplicationPublishedPorts(ctx context.Context, applicationID string, patch PublishedPortsPatch) (domain.Object, error) {
	return r.upsertApplicationConfig(ctx, applicationID, domain.Object{}, &patch)
}

func applyPublishedPortPatch(existing, result domain.Object, patch PublishedPortsPatch) error {
	if existing == nil || patch.ExpectedUpdatedAt == "" || stringValue(existing["updatedAt"]) != patch.ExpectedUpdatedAt {
		return errors.New("APPLICATION_CONFIGURATION_CHANGED")
	}
	runtime := clonePublishedPortRuntime(result)
	seen := map[string]bool{}
	for _, entry := range patch.Ports {
		if entry.PortName == "" || entry.PublishedPort != nil && (*entry.PublishedPort < 0 || *entry.PublishedPort > 65535) {
			return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
		}
		key := entry.PortName
		if seen[key] {
			return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
		}
		seen[key] = true
		target := findObjectBy(objectSlice(runtime["ports"]), "name", entry.PortName)
		if target == nil {
			return errors.New("APPLICATION_CONFIGURATION_CHANGED")
		}
		delete(target, "publishedPort")
		if entry.PublishedPort != nil && *entry.PublishedPort > 0 {
			target["publishedPort"] = *entry.PublishedPort
		}
	}
	result["containerConfig"] = runtime
	return nil
}

// 未提交的公开端口沿用最新值；删除仍有直连映射的声明必须先显式清除映射。
func preservePublishedPorts(existing, result, input domain.Object) error {
	_, changed := input["containerConfig"]
	if !changed || existing == nil {
		return nil
	}
	previous := objectMapFromAny(existing["containerConfig"])
	next := clonePublishedPortRuntime(result)
	for _, old := range objectSlice(previous["ports"]) {
		current := findObjectBy(objectSlice(next["ports"]), "name", stringValue(old["name"]))
		if current == nil {
			if numberValue(old["publishedPort"]) > 0 {
				return errors.New("APPLICATION_PUBLISHED_PORT_IN_USE")
			}
			continue
		}
		if _, present := current["publishedPort"]; !present && old["publishedPort"] != nil {
			current["publishedPort"] = old["publishedPort"]
		}
	}
	result["containerConfig"] = next
	return nil
}

// 端口补丁只修改复制后的嵌套字段，避免污染原始状态或尚未提交的调用方对象。
func clonePublishedPortRuntime(config domain.Object) domain.Object {
	runtime := domain.CloneObject(objectMapFromAny(config["containerConfig"]))
	if ports, ok := runtime["ports"]; ok {
		runtime["ports"] = domain.CloneObjectSlice(objectSlice(ports))
	}
	return runtime
}
