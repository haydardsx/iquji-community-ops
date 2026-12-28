package application

import "github.com/haydardsx/iquji-community-ops/server/internal/domain"

// 资产标识与部署标识可能相同。插件的业务对象标识属于插件自己的命名空间。
func remapAssetBinding(ref domain.Object, plan restoreObjectPlan) {
	ids := plan.idMap
	if ref["assetKind"] == "application" {
		ids = plan.assetMap
	}
	if id := stringValue(ref["assetId"]); id != "" {
		ref["assetId"] = mappedRestoreString(id, ids, nil)
	}
	if key := stringValue(ref["secretRef"]); key != "" {
		ref["secretRef"] = mappedRestoreString(key, nil, plan.secretMap)
	}
}

func restorePluginRestrictions(s *domain.State, plan restoreObjectPlan) {
	if !plan.selected[domain.BackupScopeServers] {
		return
	}
	if s.PluginChoices == nil {
		s.PluginChoices = map[string]string{}
	}
	for key, choice := range plan.choices {
		if choice == "removed" || choice == "disabled" && s.PluginChoices[key] == "" {
			s.PluginChoices[key] = choice
		}
	}
	seen := map[string]bool{}
	for _, ref := range s.AssetReferences {
		seen[deploymentDigest(ref)] = true
	}
	for _, source := range plan.references {
		ref := domain.CloneObject(source)
		remapAssetBinding(ref, plan)
		owner := stringValue(ref["instanceId"])
		if owner != "" {
			ref["instanceId"] = mappedRestoreString(owner, plan.idMap, nil)
			if ref["objectId"] == owner {
				ref["objectId"] = ref["instanceId"]
			}
		}
		key := deploymentDigest(ref)
		if !seen[key] {
			s.AssetReferences = append(s.AssetReferences, ref)
			seen[key] = true
		}
	}
}

// 旧实例可能只有绑定而没有显式登记。覆盖本机元数据之前保留占用，不能按备份回退本机授权。
func retainOverwrittenPluginReferences(s *domain.State, plan restoreObjectPlan) {
	seen := map[string]bool{}
	for _, ref := range s.AssetReferences {
		seen[deploymentDigest(ref)] = true
	}
	for _, set := range plan.sets {
		if set.kind != "plugin_instance" {
			continue
		}
		for _, incoming := range set.items {
			existing := findObjectByNaturalKey(s.PluginInstances, set.naturalKey, set.naturalKey(incoming))
			if existing == nil {
				continue
			}
			for _, field := range []string{"hostBindings", "retainedBindings"} {
				for _, ref := range instanceReferences(*s, existing, pluginBindings(existing[field])) {
					key := deploymentDigest(ref)
					if !seen[key] {
						s.AssetReferences = append(s.AssetReferences, ref)
						seen[key] = true
					}
				}
			}
		}
	}
}
