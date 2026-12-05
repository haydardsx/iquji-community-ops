package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// PublishedPortUpdate 只修改公开端口，不替换来源、服务声明或网关关联。
type PublishedPortUpdate struct {
	PortName      string `json:"portName,omitempty"`
	SlotKey       string `json:"slotKey,omitempty"`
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
		if entry.PortName != "" && entry.SlotKey != "" || entry.PublishedPort != nil && (*entry.PublishedPort < 0 || *entry.PublishedPort > 65535) {
			return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
		}
		key := entry.PortName + ":" + entry.SlotKey
		if seen[key] {
			return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
		}
		seen[key] = true
		target := runtime
		if entry.PortName != "" {
			target = findObjectBy(objectSlice(runtime["ports"]), "name", entry.PortName)
		} else if entry.SlotKey != "" {
			if len(objectSlice(runtime["ports"])) > 0 {
				return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
			}
			target = findObjectBy(objectSlice(runtime["services"]), "slotKey", entry.SlotKey)
		} else if len(objectSlice(runtime["ports"])) > 0 || runtime["containerPort"] == nil {
			return errors.New("APPLICATION_PUBLISHED_PORT_INVALID")
		}
		if target == nil {
			return errors.New("APPLICATION_CONFIGURATION_CHANGED")
		}
		delete(target, "publishedPort")
		if entry.PublishedPort != nil && *entry.PublishedPort > 0 {
			target["publishedPort"] = *entry.PublishedPort
		}
	}
	result["swarmRuntime"] = runtime
	return nil
}

// 未提交的公开端口沿用最新值；删除仍有直连映射的声明必须先显式清除映射。
func preservePublishedPorts(existing, result, input domain.Object) error {
	raw, changed := input["swarmRuntime"]
	if !changed || existing == nil {
		return nil
	}
	supplied := objectMapFromAny(raw)
	previous := objectMapFromAny(existing["swarmRuntime"])
	next := clonePublishedPortRuntime(result)
	if len(objectSlice(next["ports"])) > 0 && len(objectSlice(previous["ports"])) == 0 {
		for _, service := range objectSlice(previous["services"]) {
			if numberValue(service["publishedPort"]) > 0 {
				return errors.New("APPLICATION_PUBLISHED_PORT_IN_USE")
			}
		}
	}
	if _, present := supplied["publishedPort"]; !present && numberValue(previous["publishedPort"]) > 0 {
		if next["containerPort"] == nil || len(objectSlice(next["ports"])) > 0 {
			return errors.New("APPLICATION_PUBLISHED_PORT_IN_USE")
		}
		next["publishedPort"] = previous["publishedPort"]
	}
	for _, group := range []struct{ field, key string }{{"ports", "name"}, {"services", "slotKey"}} {
		for _, old := range objectSlice(previous[group.field]) {
			current := findObjectBy(objectSlice(next[group.field]), group.key, stringValue(old[group.key]))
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
	}
	result["swarmRuntime"] = next
	return nil
}

// 端口补丁只修改复制后的嵌套字段，避免污染原始状态或尚未提交的调用方对象。
func clonePublishedPortRuntime(config domain.Object) domain.Object {
	runtime := domain.CloneObject(objectMapFromAny(config["swarmRuntime"]))
	for _, field := range []string{"ports", "services"} {
		if value, ok := runtime[field]; ok {
			runtime[field] = domain.CloneObjectSlice(objectSlice(value))
		}
	}
	return runtime
}
