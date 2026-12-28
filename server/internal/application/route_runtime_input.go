package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type RouteRuntimeExecutor interface {
	Apply(context.Context, RouteRuntimeInput) (domain.Object, error)
	Remove(context.Context, RouteRuntimeInput) (domain.Object, error)
}

type RouteRuntimeInput struct {
	CertResolver      string
	Redirect          domain.Object
	Route             domain.Object
	ApplicationID     string
	Gateway           domain.Object
	SSHKey            string
	Domains           []domain.Object
	Services          []domain.Object
	Rules             []domain.Object
	Network           string
	ClusterID         string
	Revision          string
	HTTPPort          int
	HTTPSPort         int
	HTTPSOnly         bool
	TraefikName       string
	PossibleSnapshots []domain.Object
	Readiness         domain.Object
	Generation        string
	Log               func(string, string, string, string)
}

func boundRouteDomain(asset domain.Object) domain.Object {
	result := cloneObject(asset)
	delete(result, "redirect")
	delete(result, "redirectRuntime")
	return result
}

func routeDomainSnapshot(state domain.State, asset domain.Object, gatewayID string) (domain.Object, error) {
	if !validDomainName(stringValue(asset["name"])) {
		return nil, errors.New("ROUTE_DOMAIN_INVALID")
	}
	result := boundRouteDomain(asset)
	certificateID := stringValue(asset["certificateId"])
	if asset["discoveryTLS"] == true && certificateID == "" {
		return nil, errors.New("ROUTE_CERTIFICATE_BINDING_REQUIRED")
	}
	result["tls"] = certificateID != ""
	if certificateID == "" {
		return result, nil
	}
	certificate := findObject(state.Certificates, certificateID)
	if !supportedManagedCertificate(certificate) || stringValue(certificate["signingReleasedAt"]) != "" || !containsString(objectStringSlice(certificate["domains"]), stringValue(asset["name"])) {
		return nil, errors.New("ROUTE_CERTIFICATE_INVALID")
	}
	resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
	ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
	if resolver == nil || ingress == nil || !containsString(objectStringSlice(ingress["serverIds"]), gatewayID) {
		return nil, errors.New("ROUTE_CERTIFICATE_GATEWAY_MISMATCH")
	}
	return result, nil
}

func possibleRouteSnapshots(route domain.Object) []domain.Object {
	result := []domain.Object{}
	for _, key := range []string{"lastApplied", "pendingRemote"} {
		if snapshot := objectMapFromAny(route[key]); len(snapshot) > 0 {
			result = append(result, snapshot)
		}
	}
	return result
}
