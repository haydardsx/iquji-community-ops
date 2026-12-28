package application

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"golang.org/x/crypto/ssh"
)

//go:embed certificate_handover_remote.py
var certificateHandoverRemote string

const certificateHandoverAction domain.TaskAction = "handover_gateway_certificates"

type CertificateHandoverInput struct {
	PluginInstanceID string `json:"pluginInstanceId"`
	Revision         string `json:"revision"`
}

type certificateHandoverPlan struct {
	server       domain.Object
	instance     domain.Object
	account      domain.Object
	certificates []domain.Object
	remote       domain.Object
	revision     string
}

func certificateHandoverScope(state domain.State, serverID, instanceID string) (certificateHandoverPlan, error) {
	p := certificateHandoverPlan{server: findObject(state.Servers, serverID), instance: findObject(state.PluginInstances, instanceID)}
	if stringValue(p.server["certificateHandoverRecoveryOperationId"]) != "" {
		return p, errors.New("CERTIFICATE_HANDOVER_RECOVERY_REQUIRED")
	}
	if p.server == nil {
		return p, errors.New("SERVER_NOT_FOUND")
	}
	if !legacyCapabilityEnabled(state, "certificate-http01") || !legacyCapabilityEnabled(state, "gateway") || p.instance == nil || p.instance["pluginId"] != "iquops-cert" || p.instance["serverId"] != serverID || p.instance["status"] != "running" {
		return p, errors.New("CERTIFICATE_PLUGIN_NOT_RUNNING")
	}
	config := objectMapFromAny(p.instance["config"])
	p.account = findObject(state.CertificateAccounts, stringValue(config["certificateAccountId"]))
	if p.account == nil {
		return p, errors.New("CERTIFICATE_ACCOUNT_REQUIRED")
	}
	accountConfig := cloneObject(config)
	delete(accountConfig, "certificateAccountId")
	if !reflect.DeepEqual(accountConfig, objectMapFromAny(p.account["config"])) {
		return p, errors.New("CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH")
	}
	if tinySLBSocket(p.server) == "" {
		return p, errors.New("CERTIFICATE_GATEWAY_UNAVAILABLE")
	}
	for _, certificate := range state.Certificates {
		resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
		ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
		ids := objectStringSlice(ingress["serverIds"])
		if !slices.Contains(ids, serverID) {
			continue
		}
		if len(ids) != 1 || certificate["challengeType"] != "http-01" || stringValue(certificate["signingOwnerId"]) != "" || stringValue(certificate["signingReleasedAt"]) != "" {
			return p, errors.New("CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED")
		}
		if owner := stringValue(certificate["signingPluginInstanceId"]); owner != "" && owner != instanceID {
			return p, errors.New("CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER")
		}
		if certificate["status"] != "valid" {
			return p, errors.New("CERTIFICATE_HANDOVER_VALID_CERTIFICATE_REQUIRED")
		}
		p.certificates = append(p.certificates, cloneObject(certificate))
	}
	if len(p.certificates) == 0 {
		return p, errors.New("CERTIFICATE_HANDOVER_CERTIFICATES_REQUIRED")
	}
	slices.SortFunc(p.certificates, func(a, b domain.Object) int {
		if stringValue(a["id"]) < stringValue(b["id"]) {
			return -1
		}
		return 1
	})
	return p, nil
}

func (p certificateHandoverPlan) requests() []domain.Object {
	values := []domain.Object{}
	for _, cert := range p.certificates {
		values = append(values, domain.Object{"id": cert["id"], "ownerId": p.instance["id"], "domains": objectStringSlice(cert["domains"]), "gatewayIds": []string{stringValue(p.server["id"])}, "challengeType": "http-01"})
	}
	return values
}
func (p certificateHandoverPlan) ids() []string {
	ids := []string{}
	for _, cert := range p.certificates {
		ids = append(ids, stringValue(cert["id"]))
	}
	return ids
}
func (p certificateHandoverPlan) pluginInput() PluginExecutionInput {
	return PluginExecutionInput{Instance: p.instance, Server: p.server, Manifest: plugins.Manifest{ID: "iquops-cert"}}
}

func (r *Runtime) certificateHandoverClient(ctx context.Context, state domain.State, p certificateHandoverPlan) (*ssh.Client, error) {
	if err := r.ensureNoSwarmMaintenance(ctx, stringValue(p.server["id"])); err != nil {
		return nil, err
	}
	secret, ok := r.serverSSHSecretMaterial(ctx, state, p.server)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, p.server, secret)
	if err != nil {
		return nil, errors.New("CERTIFICATE_SSH_UNAVAILABLE")
	}
	if err = assertPluginOwnership(ctx, client, p.pluginInput()); err != nil {
		client.Close()
		return nil, err
	}
	return client, nil
}

func handoverRemote(ctx context.Context, client *ssh.Client, action string, config domain.Object) (domain.Object, error) {
	data, _ := json.Marshal(config)
	output, err := remoteOutputWithInput(ctx, client, "python3 -c "+shellQuote(certificateHandoverRemote)+" "+shellQuote(action), data)
	var value domain.Object
	_ = json.Unmarshal([]byte(output), &value)
	if code := stringValue(value["error"]); safeCertificatePluginError(code) {
		return nil, errors.New(code)
	}
	if err != nil || value == nil {
		return nil, errors.New("CERTIFICATE_HANDOVER_REMOTE_FAILED")
	}
	return value, nil
}

func (r *Runtime) inspectCertificateHandover(ctx context.Context, client *ssh.Client, p *certificateHandoverPlan) error {
	remote, err := handoverRemote(ctx, client, "inspect", domain.Object{"service": r.Config.TraefikService, "responderUrl": "http://" + certificateResponderAlias(p.server) + ":9180"})
	if err != nil {
		return err
	}
	authority, err := certificateAuthorityConfig(objectMapFromAny(p.instance["config"]))
	if err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, material := range objectSlice(remote["certificates"]) {
		if material["email"] != authority.Email || material["directoryUrl"] != authority.DirectoryURL {
			return errors.New("CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH")
		}
		names := slices.Clone(objectStringSlice(material["domains"]))
		slices.Sort(names)
		matched := false
		for _, cert := range p.certificates {
			domains := slices.Clone(objectStringSlice(cert["domains"]))
			slices.Sort(domains)
			if slices.Equal(names, domains) {
				if seen[stringValue(cert["id"])] {
					return errors.New("CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED")
				}
				seen[stringValue(cert["id"])], matched = true, true
			}
		}
		if !matched {
			return errors.New("CERTIFICATE_HANDOVER_UNTRACKED_CERTIFICATE")
		}
	}
	if len(seen) != len(p.certificates) {
		return errors.New("CERTIFICATE_ADOPTION_MATERIAL_REQUIRED")
	}
	if _, err = pluginRPC(ctx, client, p.pluginInput(), "certificate.handover_preflight", domain.Object{"requests": p.requests(), "directoryUrl": authority.DirectoryURL, "email": authority.Email, "beforeSwitch": true}); err != nil {
		return err
	}
	account, err := handoverLegacyAccount(ctx, client, *p, "preview")
	if err != nil {
		return err
	}
	if _, err = pluginRPC(ctx, client, p.pluginInput(), "certificate.handover_account_check", account); err != nil {
		return err
	}
	p.remote = remote
	p.revision = routeRevision(domain.Object{"certificates": p.certificates, "instance": p.instance, "account": p.account, "remoteRevision": remote["revision"]})
	return nil
}

func (r *Runtime) CertificateHandoverPreview(ctx context.Context, serverID, instanceID string) (domain.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	p, err := certificateHandoverScope(state, serverID, instanceID)
	if err != nil {
		return nil, err
	}
	client, err := r.certificateHandoverClient(ctx, state, p)
	if err != nil {
		return nil, err
	}
	defer client.Close()
	if err = r.inspectCertificateHandover(ctx, client, &p); err != nil {
		return nil, err
	}
	preview := []domain.Object{}
	for _, certificate := range p.certificates {
		material, readErr := readExistingCertificateMaterial(ctx, client, objectStringSlice(certificate["domains"]))
		if readErr != nil {
			return nil, readErr
		}
		pair, parseErr := tls.X509KeyPair(material.CertificatePEM, material.KeyPEM)
		if parseErr != nil || len(pair.Certificate) == 0 {
			return nil, errors.New("CERTIFICATE_MATERIAL_INVALID")
		}
		leaf, parseErr := x509.ParseCertificate(pair.Certificate[0])
		if parseErr != nil || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) {
			return nil, errors.New("CERTIFICATE_VALIDITY_INVALID")
		}
		for _, host := range objectStringSlice(certificate["domains"]) {
			if leaf.VerifyHostname(host) != nil {
				return nil, errors.New("CERTIFICATE_DOMAIN_MISMATCH")
			}
		}
		sum := sha256.Sum256(leaf.Raw)
		item := cloneObject(certificate)
		item["fingerprint"], item["expiresAt"] = hex.EncodeToString(sum[:]), leaf.NotAfter.UTC().Format(time.RFC3339)
		preview = append(preview, item)
	}
	return domain.Object{"serverId": serverID, "pluginInstanceId": instanceID, "revision": p.revision, "certificateIds": p.ids(), "certificates": preview, "outageBudgetSeconds": 120, "preservesFingerprints": true, "requiresConfirmation": true}, nil
}

func (r *Runtime) RequestCertificateHandover(ctx context.Context, serverID string, input CertificateHandoverInput) (domain.Task, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	var reused domain.Task
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return reused, err
	}
	if ok, err := reuseTaskRequest(ctx, state, &reused); ok || err != nil {
		return reused, err
	}
	p, err := certificateHandoverScope(state, serverID, input.PluginInstanceID)
	if err != nil {
		return reused, err
	}
	client, err := r.certificateHandoverClient(ctx, state, p)
	if err != nil {
		return reused, err
	}
	defer client.Close()
	if err = r.inspectCertificateHandover(ctx, client, &p); err != nil {
		return reused, err
	}
	if input.Revision == "" || input.Revision != p.revision {
		return reused, errors.New("CERTIFICATE_HANDOVER_REVISION_CHANGED")
	}
	task := newTask(string(certificateHandoverAction), "server", serverID, stringValue(p.server["name"]), domain.Object{"pluginInstanceId": input.PluginInstanceID, "revision": input.Revision, "remoteRevision": p.remote["revision"], "certificateIds": p.ids(), "originalCertificates": p.certificates, "outageBudgetSeconds": 120})
	err = r.Store.MutateState(ctx, func(current *domain.State) error {
		latest, err := certificateHandoverScope(*current, serverID, input.PluginInstanceID)
		if err != nil {
			return err
		}
		if routeRevision(domain.Object{"certificates": latest.certificates, "instance": latest.instance, "account": latest.account, "remoteRevision": p.remote["revision"]}) != input.Revision {
			return errors.New("CERTIFICATE_HANDOVER_REVISION_CHANGED")
		}
		return enqueueTaskRequest(ctx, current, &task)
	})
	return task, err
}
