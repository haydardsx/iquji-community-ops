package application

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) observeDeploymentCertificates(ctx context.Context, client certificateSSHClient, apps []domain.Object, gateway string) {
	resolver := managedTraefikResolver(r.Config.TraefikCertResolver)
	hosts := map[string][]domain.Object{}
	for _, app := range apps {
		for _, route := range objectSlice(app["routes"]) {
			if stringValue(route["gatewayServerId"]) != gateway {
				continue
			}
			for _, asset := range objectSlice(route["domains"]) {
				host := stringValue(asset["name"])
				if asset["tls"] == true && asset["certResolver"] == resolver && validDomainName(host) {
					hosts[host] = append(hosts[host], asset)
				}
			}
		}
	}
	if len(hosts) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	service := firstNonEmptyString(r.Config.TraefikService, "iquops-traefik")
	port := discoveredTraefikHTTPSPort(ctx, client, service)
	if port == 0 {
		return
	}
	// 通过网关本机监听口验证既有证书。探测并发受限，连不上时仍可恢复路由。
	var probes sync.WaitGroup
	jobs := make(chan string)
	for range min(6, len(hosts)) {
		probes.Go(func() {
			for host := range jobs {
				if fact := readDeploymentCertificate(ctx, client, host, port); fact != nil {
					for _, asset := range hosts[host] {
						asset["certificateVerification"] = fact
					}
				}
			}
		})
	}
send:
	for host := range hosts {
		select {
		case jobs <- host:
		case <-ctx.Done():
			break send
		}
	}
	close(jobs)
	probes.Wait()
}

func discoveredTraefikHTTPSPort(ctx context.Context, client sshSessionClient, service string) int {
	format := `{{index .Spec.Labels "iquops.owner"}}|{{index .Spec.Labels "iquops.component"}}|{{with .Spec.EndpointSpec}}{{json .Ports}}{{else}}null{{end}}`
	output, err := inventoryCommand(ctx, client, "docker service inspect --format "+shellQuote(format)+" "+shellQuote(service)+" && printf '\\n__IQUOPS_OK__'", 8192)
	if err != nil {
		return 0
	}
	parts := strings.SplitN(output, "|", 3)
	if len(parts) != 3 || parts[0] != "iquops" || (parts[1] != "traefik_gateway" && parts[1] != "traefik") {
		return 0
	}
	var ports []struct {
		Protocol, PublishMode     string
		TargetPort, PublishedPort int
	}
	if json.Unmarshal([]byte(parts[2]), &ports) != nil {
		return 0
	}
	for _, port := range ports {
		if port.Protocol == "tcp" && port.PublishMode == "host" && port.TargetPort == 443 && port.PublishedPort > 0 && port.PublishedPort <= 65535 {
			return port.PublishedPort
		}
	}
	return 0
}

func readDeploymentCertificate(ctx context.Context, client certificateSSHClient, host string, port int) domain.Object {
	conn, err := dialCertificateTLS(ctx, client, host, port)
	if err != nil {
		return nil
	}
	defer conn.Close()
	peer := conn.ConnectionState().PeerCertificates
	if len(peer) == 0 || certificateIssuerName(peer[0]) != "Let's Encrypt" {
		return nil
	}
	return domain.Object{"expiresAt": peer[0].NotAfter.UTC().Format(time.RFC3339), "checkedAt": domain.Now()}
}

func importDeploymentCertificate(state *domain.State, asset, observed domain.Object, gateway, localResolver string) {
	asset["discoveryTLS"] = true
	if localResolver == "" || observed["certResolver"] != localResolver {
		return
	}
	name := stringValue(asset["name"])
	certID := stringValue(asset["certificateId"])
	if certID == "" {
		certID = "cert_recovered_" + routeRevision([]string{name, gateway})
		if findObject(state.Certificates, certID) == nil {
			_, resolver, err := ensureManagedVerificationEntry(state, []string{gateway})
			if err != nil {
				return
			}
			now := domain.Now()
			state.Certificates = append(state.Certificates, domain.Object{"id": certID, "name": name, "issuer": "lets_encrypt", "challengeType": "http-01", "domains": []string{name}, "resolverId": resolver["id"], "status": "pending", "renewalStatus": "pending", "createdAt": now, "updatedAt": now})
		}
		asset["certificateId"] = certID
	}
	verification := objectMapFromAny(observed["certificateVerification"])
	checkedAt := stringValue(verification["checkedAt"])
	expiresAt := stringValue(verification["expiresAt"])
	expires, err := time.Parse(time.RFC3339, expiresAt)
	if err != nil || !expires.After(time.Now()) {
		return
	}
	certificate := findObject(state.Certificates, certID)
	resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
	ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
	if certificate["issuer"] != "lets_encrypt" || certificate["challengeType"] != "http-01" ||
		!equalStringSlices(objectStringSlice(certificate["domains"]), []string{name}) ||
		!equalStringSlices(objectStringSlice(ingress["serverIds"]), []string{gateway}) ||
		!observedAfter(checkedAt, stringValue(certificate["lastVerifiedAt"])) {
		return
	}
	certificate["status"], certificate["renewalStatus"] = "valid", "managed"
	certificate["lastVerifiedAt"], certificate["expiresAt"] = checkedAt, expiresAt
	certificate["lastErrorCode"], certificate["lastErrorSummary"] = "", ""
	certificate["updatedAt"] = domain.Now()
}
