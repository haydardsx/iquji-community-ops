package application

import (
	"errors"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func validateArchivedPlugins(data *domain.BackupServersData) error {
	state := domain.State{PluginPackages: data.PluginPackages}
	for _, pkg := range data.PluginPackages {
		if pkg["builtin"] == true {
			return errors.New("BACKUP_PLUGIN_BUILTIN_OVERRIDE")
		}
		manifest, err := pluginManifest(pkg)
		if err != nil {
			return err
		}
		if pkg["id"] != manifest.ID+"@"+manifest.Version {
			return errors.New("BACKUP_PLUGIN_PACKAGE_INVALID")
		}
		digest := stringValue(pkg["digest"])
		if len(digest) != 64 || strings.Trim(digest, "0123456789abcdef") != "" {
			return errors.New("BACKUP_PLUGIN_PACKAGE_INVALID")
		}
		if len(stringValue(pkg["frontendHtml"])) > plugins.MaxPackageBytes {
			return errors.New("BACKUP_PLUGIN_PACKAGE_INVALID")
		}
	}
	servers := map[string]bool{}
	for _, server := range data.Servers {
		servers[stringValue(server["id"])] = true
	}
	for _, instance := range data.PluginInstances {
		manifest, err := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
		if err != nil {
			return err
		}
		if !servers[stringValue(instance["serverId"])] || instance["pluginId"] != manifest.ID || instance["version"] != manifest.Version {
			return errors.New("BACKUP_PLUGIN_INSTANCE_INVALID")
		}
		if !applicationResourceName.MatchString(stringValue(instance["id"])) {
			return errors.New("BACKUP_PLUGIN_INSTANCE_INVALID")
		}
		permissions := objectStringSlice(instance["permissions"])
		for _, permission := range permissions {
			if !slices.Contains(manifest.Permissions, permission) {
				return errors.New("PLUGIN_PERMISSION_INVALID")
			}
		}
		if err = manifest.ValidateBindings(pluginBindings(instance["hostBindings"]), permissions); err != nil {
			return err
		}
		config := objectMapFromAny(instance["config"])
		if config == nil {
			config = domain.Object{}
		}
		if err = plugins.ValidateValue(manifest.ConfigSchema, config); err != nil {
			return err
		}
	}
	return nil
}

// 覆盖恢复不能用同名同版本的另一份制品替换本机已授权的实例。
func validateRestorePackageIdentity(current, incoming domain.State) error {
	for _, pkg := range incoming.PluginPackages {
		existing := findObject(current.PluginPackages, stringValue(pkg["id"]))
		if existing == nil {
			continue
		}
		if existing["digest"] != pkg["digest"] || routeRevision(existing["manifest"]) != routeRevision(pkg["manifest"]) || stringValue(existing["frontendHtml"]) != stringValue(pkg["frontendHtml"]) {
			return errors.New("PLUGIN_PACKAGE_VERSION_CONFLICT")
		}
	}
	return nil
}
