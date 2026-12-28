package plugins

import (
	"encoding/json"
	"errors"
	"slices"
)

// HostCapability 只声明具名能力；实际资产引用必须在实例配置时单独批准。
type HostCapability struct {
	Name       string          `json:"name"`
	Kind       string          `json:"kind"`
	Permission string          `json:"permission"`
	Schema     json.RawMessage `json:"schema,omitempty"`
}
type HostBinding struct {
	AssetKind string `json:"assetKind,omitempty"`
	AssetID   string `json:"assetId,omitempty"`
	ObjectID  string `json:"objectId,omitempty"`

	Name      string `json:"name"`
	SecretRef string `json:"secretRef,omitempty"`
}

func (m Manifest) ValidateHost() error {
	seen := map[string]bool{}
	for _, h := range m.HostCapabilities {
		if !ValidID(h.Name) || seen[h.Name] || !slices.Contains(m.Permissions, h.Permission) || !slices.Contains([]string{"secret-read", "instance-query", "configuration", "asset-read"}, h.Kind) {
			return errors.New("PLUGIN_HOST_CAPABILITY_INVALID")
		}
		seen[h.Name] = true
		if h.Kind == "configuration" {
			if _, err := schema(h.Schema); err != nil {
				return err
			}
		}
	}
	return nil
}
func (m Manifest) ValidateBindings(bindings []HostBinding, permissions []string) error {
	seen := map[string]bool{}
	for _, b := range bindings {
		var capability *HostCapability
		for _, h := range m.HostCapabilities {
			if h.Name == b.Name {
				copy := h
				capability = &copy
			}
		}
		if capability == nil || seen[b.Name] || !slices.Contains(permissions, capability.Permission) {
			return errors.New("PLUGIN_HOST_BINDING_DENIED")
		}
		seen[b.Name] = true
		if capability.Kind == "asset-read" {
			if !slices.Contains([]string{"project", "application", "server", "domain"}, b.AssetKind) || b.AssetID == "" || len(b.AssetID) > 160 || b.ObjectID == "" || len(b.ObjectID) > 160 {
				return errors.New("PLUGIN_HOST_BINDING_INVALID")
			}
		} else if b.AssetKind != "" || b.AssetID != "" || b.ObjectID != "" {
			return errors.New("PLUGIN_HOST_BINDING_INVALID")
		}
		if (capability.Kind == "secret-read") != (b.SecretRef != "") {
			return errors.New("PLUGIN_HOST_BINDING_INVALID")
		}
	}
	return nil
}
