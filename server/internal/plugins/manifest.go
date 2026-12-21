package plugins

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"strings"

	"github.com/google/jsonschema-go/jsonschema"
)

const ProtocolVersion = 1

type Action struct {
	ID          string          `json:"id"`
	Title       string          `json:"title"`
	ControlID   string          `json:"controlId"`
	Permission  string          `json:"permission"`
	ReadOnly    bool            `json:"readOnly,omitempty"`
	InputSchema json.RawMessage `json:"inputSchema"`
}

// HomeCard 声明插件在平台首页提供的只读摘要卡片。
type HomeCard struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	DefaultSize string `json:"defaultSize"`
	Action      string `json:"action"`
}

type Dependency struct {
	ID      string `json:"id"`
	Version string `json:"version"`
}

type Manifest struct {
	EnvironmentRequirements []EnvironmentRequirement `json:"environmentRequirements,omitempty"`
	HostCapabilities        []HostCapability         `json:"hostCapabilities,omitempty"`
	ID                      string                   `json:"id"`
	Name                    string                   `json:"name"`
	Version                 string                   `json:"version"`
	ProtocolVersion         int                      `json:"protocolVersion"`
	Image                   string                   `json:"image,omitempty"`
	Capabilities            []string                 `json:"capabilities"`
	Permissions             []string                 `json:"permissions"`
	Dependencies            []Dependency             `json:"dependencies"`
	ConfigSchema            json.RawMessage          `json:"configSchema"`
	Actions                 []Action                 `json:"actions"`
	HomeCards               []HomeCard               `json:"homeCards,omitempty"`
	Frontend                string                   `json:"frontend,omitempty"`
	Reversible              bool                     `json:"reversible"`
}

var identifier = regexp.MustCompile(`^[a-z][a-z0-9-]{1,63}$`)
var version = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)
var imageDigest = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:/-]*@sha256:[a-f0-9]{64}$`)

func ValidID(value string) bool { return identifier.MatchString(value) }

func DecodeManifest(data []byte, builtin bool) (Manifest, error) {
	var manifest Manifest
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(&manifest); err != nil {
		return manifest, errors.New("PLUGIN_MANIFEST_INVALID")
	}
	if d.Decode(new(any)) != io.EOF {
		return manifest, errors.New("PLUGIN_MANIFEST_INVALID")
	}
	return manifest, manifest.Validate(builtin)
}

func (m Manifest) Validate(builtin bool) error {
	if !ValidID(m.ID) || !version.MatchString(m.Version) || strings.TrimSpace(m.Name) == "" || len(m.Name) > 120 {
		return errors.New("PLUGIN_MANIFEST_INVALID")
	}
	if m.ProtocolVersion != ProtocolVersion {
		return errors.New("PLUGIN_PROTOCOL_UNSUPPORTED")
	}
	if !builtin && strings.HasPrefix(m.ID, "iquops-") {
		return errors.New("PLUGIN_ID_RESERVED")
	}
	if !builtin && !imageDigest.MatchString(m.Image) {
		return errors.New("PLUGIN_IMAGE_DIGEST_REQUIRED")
	}
	if !m.Reversible {
		return errors.New("PLUGIN_IRREVERSIBLE_MIGRATION_UNSUPPORTED")
	}
	if m.Frontend != "" && m.Frontend != "ui/index.html" {
		return errors.New("PLUGIN_FRONTEND_INVALID")
	}
	if _, err := schema(m.ConfigSchema); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, permission := range m.Permissions {
		if !ValidID(permission) || seen[permission] {
			return errors.New("PLUGIN_PERMISSION_INVALID")
		}
		seen[permission] = true
	}
	ids := map[string]bool{}
	for _, action := range m.Actions {
		if !ValidID(action.ID) || ids[action.ID] || action.Title == "" || action.ControlID != "plugin."+m.ID+"."+action.ID || !seen[action.Permission] {
			return errors.New("PLUGIN_ACTION_INVALID")
		}
		ids[action.ID] = true
		if _, err := schema(action.InputSchema); err != nil {
			return err
		}
	}
	homeCardIDs := map[string]bool{}
	for _, card := range m.HomeCards {
		if !ValidID(card.ID) || homeCardIDs[card.ID] || strings.TrimSpace(card.Title) == "" || len(card.Title) > 120 {
			return errors.New("PLUGIN_HOME_CARD_INVALID")
		}
		if card.DefaultSize != "small" && card.DefaultSize != "medium" && card.DefaultSize != "large" {
			return errors.New("PLUGIN_HOME_CARD_INVALID")
		}
		var declared *Action
		for index := range m.Actions {
			if m.Actions[index].ID == card.Action {
				declared = &m.Actions[index]
				break
			}
		}
		if declared == nil || !declared.ReadOnly || !strings.Contains(strings.ToLower(declared.Permission), "read") || ValidateValue(declared.InputSchema, map[string]any{}) != nil {
			return errors.New("PLUGIN_HOME_CARD_INVALID")
		}
		homeCardIDs[card.ID] = true
	}
	for _, dep := range m.Dependencies {
		if !ValidID(dep.ID) || dep.ID == m.ID || !version.MatchString(dep.Version) {
			return errors.New("PLUGIN_DEPENDENCY_INVALID")
		}
	}
	if err := m.ValidateEnvironment(); err != nil {
		return err
	}
	return m.ValidateHost()
}

func schema(raw json.RawMessage) (*jsonschema.Resolved, error) {
	var s jsonschema.Schema
	if len(raw) == 0 || json.Unmarshal(raw, &s) != nil || s.Type != "object" {
		return nil, errors.New("PLUGIN_SCHEMA_INVALID")
	}
	// 插件 schema 必须自包含，解析期间不访问外部网络。
	resolved, err := s.Resolve(nil)
	if err != nil {
		return nil, errors.New("PLUGIN_SCHEMA_INVALID")
	}
	return resolved, nil
}

func ValidateValue(raw json.RawMessage, value any) error {
	s, err := schema(raw)
	if err != nil {
		return err
	}
	if err = s.Validate(value); err != nil {
		return errors.New("PLUGIN_INPUT_INVALID")
	}
	return nil
}

func Builtins() []Manifest {
	object := json.RawMessage(`{"type":"object","additionalProperties":true}`)
	items := []Manifest{}
	for _, item := range []struct {
		id, name     string
		capabilities []string
	}{{"iquops-deploy", "项目部署", []string{"application-deployment", "jenkins-build"}}, {"iquops-health", "服务器监控", []string{"host-monitoring"}}, {"iquops-tinyslb", "网关插件", []string{"gateway", "ingress-traefik"}}, {"iquops-frps", "FRPS", []string{"tunnel-server"}}, {"iquops-cert", "证书", []string{"certificate-http01"}}} {
		items = append(items, Manifest{ID: item.id, Name: item.name, Version: "1.0.0", ProtocolVersion: 1, Capabilities: item.capabilities, Permissions: []string{}, Dependencies: []Dependency{}, ConfigSchema: object, Actions: []Action{}, Reversible: true})
	}

	for i := range items {
		m := &items[i]
		m.EnvironmentRequirements = []EnvironmentRequirement{{Capability: "container.runtime"}}
		if m.ID != "iquops-deploy" {
			m.EnvironmentRequirements = append(m.EnvironmentRequirements, EnvironmentRequirement{Capability: "container.orchestration"})
		}
		if m.ID == "iquops-health" {
			m.EnvironmentRequirements = nil
		}
		m.ConfigSchema = json.RawMessage(`{"type":"object","additionalProperties":false}`)
		if m.ID == "iquops-cert" {
			m.Dependencies = []Dependency{{ID: "iquops-tinyslb", Version: "1.0.0"}}
		}
		m.Permissions = []string{"status-read"}
		m.Actions = []Action{{ID: "status", Title: "查询状态", ControlID: "plugin." + m.ID + ".status", Permission: "status-read", ReadOnly: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)}}
		m.HomeCards = []HomeCard{{ID: "summary", Title: m.Name, Description: "插件只读摘要", DefaultSize: "small", Action: "status"}}
		if m.ID == "iquops-deploy" {
			m.HomeCards[0] = HomeCard{ID: "summary", Title: "项目部署", Description: "应用部署与运行状态", DefaultSize: "medium", Action: "status"}
		}
		if m.ID == "iquops-health" {
			m.HomeCards[0] = HomeCard{ID: "summary", Title: "服务器健康", Description: "受管主机与探针状态", DefaultSize: "medium", Action: "status"}
		}
		if m.ID == "iquops-tinyslb" {
			m.HomeCards[0] = HomeCard{ID: "summary", Title: "网关", Description: "网关插件实例状态", DefaultSize: "small", Action: "status"}
		}
		if m.ID == "iquops-cert" {
			m.HomeCards[0] = HomeCard{ID: "summary", Title: "证书", Description: "证书插件实例状态", DefaultSize: "small", Action: "status"}
		}
		if m.ID == "iquops-frps" {
			m.HomeCards[0] = HomeCard{ID: "summary", Title: "FRPS", Description: "内网穿透隧道状态", DefaultSize: "small", Action: "status"}
		}
		if m.ID == "iquops-tinyslb" {
			m.ConfigSchema = json.RawMessage(`{"type":"object","properties":{"driver":{"type":"string","enum":["traefik","nginx","caddy","cloud-slb"]}},"additionalProperties":false}`)
		}
		if m.ID == "iquops-deploy" {
			m.ConfigSchema = json.RawMessage(`{"type":"object","properties":{"role":{"type":"string","enum":["runtime","build"],"default":"runtime"}},"additionalProperties":false}`)
		}
		if m.ID == "iquops-cert" {
			m.ConfigSchema = json.RawMessage(`{"type":"object","properties":{"certificateAccountId":{"type":"string"},"provider":{"type":"string","enum":["letsencrypt","letsencrypt-staging","zerossl","buypass","custom"]},"email":{"type":"string"},"directoryUrl":{"type":"string"},"termsAccepted":{"type":"boolean"},"eabEnabled":{"type":"boolean"}},"additionalProperties":false}`)
			m.Permissions = append(m.Permissions, "certificate-eab", "certificate-request")
			m.HostCapabilities = []HostCapability{{Name: "eab-kid", Kind: "secret-read", Permission: "certificate-eab"}, {Name: "eab-hmac-key", Kind: "secret-read", Permission: "certificate-eab"}}
			m.Actions = append(m.Actions, Action{ID: "request", Title: "签发或续期证书", ControlID: "plugin.iquops-cert.request", Permission: "certificate-request", InputSchema: json.RawMessage(`{"type":"object","required":["certificateId"],"properties":{"certificateId":{"type":"string","minLength":1}},"additionalProperties":false}`)})
			m.Permissions = append(m.Permissions, "certificate-release")
			m.Actions = append(m.Actions, Action{ID: "release", Title: "释放签发负责人并停止续期", ControlID: "plugin.iquops-cert.release", Permission: "certificate-release", InputSchema: json.RawMessage(`{"type":"object","required":["certificateId"],"properties":{"certificateId":{"type":"string","minLength":1}},"additionalProperties":false}`)})
		}
	}
	return items
}
