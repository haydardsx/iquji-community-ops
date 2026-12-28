package application

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// CertificateAccountInput 仅保存签发配置与受控秘密引用，不保存 ACME 私钥或 EAB 明文。
type CertificateAccountInput struct {
	Name         string                `json:"name"`
	Config       domain.Object         `json:"config"`
	HostBindings []plugins.HostBinding `json:"hostBindings"`
}

func (r *Runtime) CertificateAccounts(ctx context.Context) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	items := []domain.Object{}
	for _, account := range state.CertificateAccounts {
		item := cloneObject(account)
		item["inUse"] = certificateAccountInUse(state, stringValue(account["id"]))
		items = append(items, item)
	}
	return domain.Object{"items": items}, err
}

func validateCertificateAccount(state domain.State, input CertificateAccountInput) error {
	if err := validateCertificateAccountDefinition(input); err != nil {
		return err
	}
	var manifest plugins.Manifest
	for _, item := range plugins.Builtins() {
		if item.ID == "iquops-cert" {
			manifest = item
		}
	}
	if err := plugins.ValidateValue(manifest.ConfigSchema, input.Config); err != nil {
		return err
	}
	return validatePluginHostBindings(state, manifest, input.HostBindings, []string{"certificate-eab"})
}

func validateCertificateAccountDefinition(input CertificateAccountInput) error {
	if strings.TrimSpace(input.Name) == "" || len(input.Name) > 120 {
		return errors.New("CERTIFICATE_ACCOUNT_NAME_INVALID")
	}
	for key := range input.Config {
		switch key {
		case "provider", "email", "directoryUrl", "termsAccepted", "eabEnabled":
		default:
			return errors.New("CERTIFICATE_PLUGIN_CONFIG_INVALID")
		}
	}
	provider := stringValue(input.Config["provider"])
	if provider != "letsencrypt" && provider != "letsencrypt-staging" && provider != "zerossl" && provider != "custom" {
		return errors.New("CERTIFICATE_CA_INVALID")
	}
	if provider != "letsencrypt" && provider != "letsencrypt-staging" && strings.TrimSpace(stringValue(input.Config["email"])) == "" || len(stringValue(input.Config["email"])) > 254 || strings.ContainsAny(stringValue(input.Config["email"]), "\r\n") {
		return errors.New("CERTIFICATE_PLUGIN_CONFIG_INVALID")
	}
	if input.Config["termsAccepted"] != true {
		return errors.New("CERTIFICATE_TERMS_REQUIRED")
	}
	permissions := []string{"certificate-eab"}
	if err := validateCertificateAuthorityConfig(input.Config, input.HostBindings, permissions); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, binding := range input.HostBindings {
		if (binding.Name != "eab-kid" && binding.Name != "eab-hmac-key") || binding.SecretRef == "" || seen[binding.Name] {
			return errors.New("PLUGIN_HOST_BINDING_INVALID")
		}
		seen[binding.Name] = true
	}
	return nil
}

func certificateAccountInUse(state domain.State, id string) bool {
	for _, instance := range state.PluginInstances {
		if certificateAccountReference(instance, id) {
			return true
		}
	}
	for _, task := range state.Tasks {
		if domain.IsTaskActive(task.Status) && certificateAccountReference(task.Payload, id) {
			return true
		}
	}
	for _, template := range state.ApplicationTemplates {
		if certificateAccountReference(template, id) {
			return true
		}
	}
	return false
}

func certificateAccountReference(value any, id string) bool {
	if object := objectMapFromAny(value); len(object) > 0 {
		if object["certificateAccountId"] == id {
			return true
		}
		for _, child := range object {
			if certificateAccountReference(child, id) {
				return true
			}
		}
	} else {
		for _, child := range objectSlice(value) {
			if certificateAccountReference(child, id) {
				return true
			}
		}
	}
	return false
}

func (r *Runtime) RequestCertificateAccount(ctx context.Context, action, id string, input CertificateAccountInput) (domain.Task, error) {
	if input.HostBindings == nil {
		input.HostBindings = []plugins.HostBinding{}
	}
	task := domain.Task{}
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		if action != "save_certificate_account" && action != "delete_certificate_account" {
			return errors.New("TASK_ACTION_UNSUPPORTED")
		}
		creating := id == ""
		if creating {
			if action == "delete_certificate_account" {
				return errors.New("CERTIFICATE_ACCOUNT_NOT_FOUND")
			}
			id = domain.NewID("acme")
		}
		current := findObject(state.CertificateAccounts, id)
		if !creating && current == nil {
			return errors.New("CERTIFICATE_ACCOUNT_NOT_FOUND")
		}
		if action == "save_certificate_account" {
			if err := validateCertificateAccount(*state, input); err != nil {
				return err
			}
		}
		if certificateAccountInUse(*state, id) && (action == "delete_certificate_account" || !reflect.DeepEqual(objectMapFromAny(current["config"]), input.Config) || !slices.Equal(pluginBindings(current["hostBindings"]), input.HostBindings)) {
			return errors.New("CERTIFICATE_ACCOUNT_IN_USE")
		}
		// 排队前规范化引用列表，确保持久化前后的秘密锁范围一致。
		payload := pluginObject(input)
		payload["name"], payload["creating"] = strings.TrimSpace(input.Name), creating
		task = newTask(action, "certificate_account", id, firstNonEmptyString(strings.TrimSpace(input.Name), stringValue(current["name"])), payload)
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeCertificateAccount(ctx context.Context, task domain.Task) (string, error) {
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		current := findObject(state.CertificateAccounts, task.TargetID)
		if current == nil && task.Payload["creating"] != true {
			return errors.New("CERTIFICATE_ACCOUNT_NOT_FOUND")
		}
		input := CertificateAccountInput{Name: stringValue(task.Payload["name"]), Config: objectMapFromAny(task.Payload["config"]), HostBindings: pluginBindings(task.Payload["hostBindings"])}
		if input.HostBindings == nil {
			input.HostBindings = []plugins.HostBinding{}
		}
		if certificateAccountInUse(*state, task.TargetID) && (task.Action == "delete_certificate_account" || !reflect.DeepEqual(objectMapFromAny(current["config"]), input.Config) || !slices.Equal(pluginBindings(current["hostBindings"]), input.HostBindings)) {
			return errors.New("CERTIFICATE_ACCOUNT_IN_USE")
		}
		if task.Action == "delete_certificate_account" {
			state.CertificateAccounts = domain.DeleteObjectByID(state.CertificateAccounts, task.TargetID)
			return nil
		}
		if err := validateCertificateAccount(*state, input); err != nil {
			return err
		}
		for _, item := range state.CertificateAccounts {
			if item["id"] != task.TargetID && strings.EqualFold(stringValue(item["name"]), input.Name) {
				return errors.New("CERTIFICATE_ACCOUNT_NAME_CONFLICT")
			}
		}
		if current == nil {
			current = domain.Object{"id": task.TargetID, "createdAt": domain.Now()}
			state.CertificateAccounts = append(state.CertificateAccounts, current)
		}
		current["name"], current["config"], current["hostBindings"], current["updatedAt"] = input.Name, input.Config, input.HostBindings, domain.Now()
		return nil
	})
	return "签发账户已更新", err
}

// 安装和配置只使用签发账户中已批准的配置及凭据引用。
func resolveCertificateAccount(state domain.State, input *PluginOperationInput, task *domain.Task) error {
	id := stringValue(input.Config["certificateAccountId"])
	if id == "" {
		return errors.New("CERTIFICATE_ACCOUNT_REQUIRED")
	}
	account := findObject(state.CertificateAccounts, id)
	if account == nil {
		return errors.New("CERTIFICATE_ACCOUNT_NOT_FOUND")
	}
	input.Config = cloneObject(objectMapFromAny(account["config"]))
	input.Config["certificateAccountId"] = id
	input.HostBindings = pluginBindings(account["hostBindings"])
	task.Payload["config"], task.Payload["hostBindings"] = input.Config, pluginObject(input)["hostBindings"]
	return nil
}
