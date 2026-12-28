package application

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 授权只允许读取所选资产的公开资料。服务器连接凭据、密钥与业务状态不进入插件策略。
func boundAsset(s domain.State, kind, id string) domain.Object {
	var item domain.Object
	switch kind {
	case "application":
		item = findObject(s.ApplicationAssets, id)
	case "project":
		item = findObject(s.Projects, id)
	case "server":
		item = findObject(s.Servers, id)
	case "domain":
		item = findObject(s.Domains, id)
	}
	if item == nil || id == "" {
		return nil
	}
	return pickDeploymentFields(item, "id", "name", "description", "tags", "projectId", "parentDomainId", "serverIds", "createdAt", "updatedAt")
}

func (r *Runtime) PluginAsset(ctx context.Context, target string) (domain.Object, error) {
	kind, id, _ := strings.Cut(target, ":")
	s, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	asset := boundAsset(s, kind, id)
	if asset == nil {
		return nil, errors.New("PLUGIN_ASSET_NOT_FOUND")
	}
	return asset, nil
}

func instanceReferences(s domain.State, instance domain.Object, bindings []plugins.HostBinding) []domain.Object {
	refs := []domain.Object{}
	for _, b := range bindings {
		kind, id := b.AssetKind, b.AssetID
		if b.SecretRef != "" {
			kind = "secret_asset"
			id = stringValue(findObjectBy(s.SecretAssets, "secretRef", b.SecretRef)["id"])
		}
		if id == "" || kind == "" {
			continue
		}
		refs = append(refs, domain.Object{"pluginId": instance["pluginId"], "instanceId": instance["id"], "assetKind": kind, "assetId": id, "objectId": firstNonEmptyString(b.ObjectID, stringValue(instance["id"])), "purpose": b.Name, "policy": "block"})
	}
	return refs
}

// 仅已确认的实例操作替换自己的登记。停用、丢失包、探测失败均不能释放占用。
func replaceInstanceReferences(s *domain.State, instance domain.Object, bindings []plugins.HostBinding) {
	s.AssetReferences = slices.DeleteFunc(s.AssetReferences, func(ref domain.Object) bool {
		return ref["instanceId"] == instance["id"] && ref["pluginId"] == instance["pluginId"]
	})
	s.AssetReferences = append(s.AssetReferences, instanceReferences(*s, instance, bindings)...)
}

func blockingReferences(s domain.State, kind, id string) []domain.Object {
	refs := []domain.Object{}
	seen := map[string]bool{}
	add := func(ref domain.Object) {
		if ref["assetKind"] == kind && ref["assetId"] == id {
			key := deploymentDigest(ref)
			if !seen[key] {
				refs = append(refs, ref)
				seen[key] = true
			}
		}
	}
	for _, ref := range s.AssetReferences {
		add(ref)
	}
	for _, route := range s.GatewayRoutes {
		if (kind == "application" && route.ApplicationID == id) || (kind == "server" && route.ServerID == id) || (kind == "domain" && slices.Contains(route.ReferencedDomains(), id)) {
			add(domain.Object{"assetKind": kind, "assetId": id, "pluginId": legacyCapabilityOwner["gateway"], "objectId": route.ID, "purpose": "gateway-route", "policy": "block"})
		}
	}
	for _, instance := range s.PluginInstances {
		for _, field := range []string{"hostBindings", "retainedBindings"} {
			for _, ref := range instanceReferences(s, instance, pluginBindings(instance[field])) {
				add(ref)
			}
		}
	}
	for _, task := range s.Tasks {
		if !domain.IsTaskActive(task.Status) {
			continue
		}
		steps := append([]domain.Object{task.Payload}, objectSlice(objectMapFromAny(task.Payload["plan"])["plugins"])...)
		for _, step := range steps {
			for _, b := range pluginBindings(step["hostBindings"]) {
				if b.SecretRef != "" {
					b.AssetKind = "secret_asset"
					b.AssetID = stringValue(findObjectBy(s.SecretAssets, "secretRef", b.SecretRef)["id"])
				}
				if b.AssetID == "" {
					continue
				}
				add(domain.Object{"assetKind": b.AssetKind, "assetId": b.AssetID, "instanceId": step["instanceId"], "pluginId": objectMapFromAny(objectMapFromAny(step["packageSnapshot"])["manifest"])["id"], "objectId": task.ID, "purpose": b.Name, "policy": "block"})
			}
		}
	}
	if kind == "application" || kind == "project" {
		for _, d := range s.Applications {
			assetID := firstNonEmptyString(stringValue(d["parentApplicationId"]), stringValue(d["id"]))
			if kind == "project" {
				assetID = stringValue(d["projectId"])
			}
			add(domain.Object{"pluginId": legacyCapabilityOwner["application-deployment"], "assetKind": kind, "assetId": assetID, "objectId": d["id"], "purpose": "deployment", "policy": "block"})
		}
	}
	return refs
}

type AssetReferenceError struct{ References []domain.Object }

func (*AssetReferenceError) Error() string { return "ASSET_REFERENCE_BLOCKED" }

func checkAssetReferences(s domain.State, kind, id string) error {
	if refs := blockingReferences(s, kind, id); len(refs) > 0 {
		return &AssetReferenceError{refs}
	}
	return nil
}

// 旧部署保留显示名副本，始终按稳定资产标识同步。
func notifyAssetName(s domain.State, asset domain.Object) error {
	for _, deployment := range s.Applications {
		if deployment["parentApplicationId"] == asset["id"] {
			if deployment["projectId"] != asset["projectId"] {
				return errors.New("APPLICATION_PROJECT_CHANGE_REQUIRES_NO_DEPLOYMENTS")
			}
			deployment["name"] = asset["name"]
		}
	}
	return nil
}
