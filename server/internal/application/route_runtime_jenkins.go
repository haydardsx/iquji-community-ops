package application

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// 部署用例只声明入口；网关适配层负责检查能力及交付内部 mTLS 材料。
func prepareJenkinsGateway(ctx context.Context, j *jenkinsAccessRemote) (gateway.GatewayProvider, error) {
	provider, err := remoteGatewayProvider(j.gateway, j.route.Gateway)
	if err != nil {
		return nil, err
	}
	if err := checkJenkinsGateway(ctx, provider); err != nil {
		return nil, err
	}
	return provider, nil
}

func checkJenkinsGateway(ctx context.Context, provider gateway.GatewayProvider) error {
	if _, err := provider.Status(ctx); err != nil {
		return errors.New("GATEWAY_INSTANCE_UNAVAILABLE")
	}
	capabilities := provider.Capabilities()
	if !capabilities.Routes || !capabilities.AtomicBatch || !capabilities.Certificates || !capabilities.Health {
		return gateway.ErrUnsupported
	}
	return nil
}

func installJenkinsGateway(ctx context.Context, provider gateway.GatewayProvider, j *jenkinsAccessRemote, host string, port int, ca string, client accessIdentity) error {
	release, err := lockGatewayMutation(ctx, j.gateway)
	if err != nil {
		return err
	}
	defer release()
	dir := "jenkins-" + j.route.Revision
	for name, value := range map[string]string{"ca.pem": ca, "cert.pem": client.cert, "key.pem": client.key} {
		if err := writeRemoteFile(ctx, j.gateway, traefikRemoteRoot+"/certificates/"+dir+"/"+name, value); err != nil {
			return errors.New("ROUTE_CONFIG_UPLOAD_FAILED")
		}
	}
	ip := net.ParseIP(strings.Trim(host, "[]"))
	if ip == nil && validDomainName(host) {
		output, lookupErr := remoteOutput(ctx, j.gateway, "getent ahosts "+shellQuote(host))
		if lookupErr == nil {
			for _, line := range strings.Split(output, "\n") {
				fields := strings.Fields(line)
				if len(fields) > 0 {
					ip = net.ParseIP(fields[0])
					if ip != nil {
						break
					}
				}
			}
		}
	}
	if ip == nil {
		return errors.New("JENKINS_GATEWAY_ADDRESS_REQUIRED")
	}
	return replaceJenkinsGateway(ctx, provider, j, jenkinsGatewaySpec(j.route, dir, ip.String(), port))
}

func jenkinsGatewaySpec(route RouteRuntimeInput, dir, address string, port int) gateway.RouteSpec {
	id := stringValue(route.Route["id"])
	base := "/certificates/" + dir + "/"
	return gateway.RouteSpec{
		ID: id, ApplicationID: route.ApplicationID, Revision: route.Revision, Marker: deploymentRouteMarker(route.Route), HTTPSOnly: true,
		Domains:          []gateway.Domain{{Name: stringValue(route.Domains[0]["name"]), TLS: true}},
		Rules:            []gateway.PathRule{{Path: "/", PathHandling: "preserve"}},
		BackendTransport: &gateway.BackendTransport{ServerName: "jenkins-forward.internal", RootCA: base + "ca.pem", Certificate: base + "cert.pem", Key: base + "key.pem"},
		Targets:          []gateway.BackendTarget{{ID: id, SlotKey: "broker", Address: address, Port: port, Weight: 100, State: "active", Scheme: "https", Health: gateway.HealthPolicy{Protocol: "tcp"}}},
	}
}

// 同一构建服务器只有一个入口批次，改绑可以原子替换相同域名的旧规则。
// 先持久化回退声明，进程退出后仍能按候选修订恢复旧入口。
func replaceJenkinsGateway(ctx context.Context, provider gateway.GatewayProvider, j *jenkinsAccessRemote, spec gateway.RouteSpec) error {
	current, err := provider.Status(ctx)
	if err != nil {
		return err
	}
	previous := objectMapFromAny(j.binding["gatewayPrevious"])
	if len(previous) == 0 {
		if current.Applications[spec.ApplicationID].Revision == spec.Revision {
			return errors.New("JENKINS_GATEWAY_RECOVERY_REQUIRED")
		}
		routes := []gateway.RouteSpec{}
		for _, route := range current.Routes {
			if route.ApplicationID == spec.ApplicationID {
				routes = append(routes, route)
			}
		}
		encoded, err := json.Marshal(domain.Object{"revision": current.Applications[spec.ApplicationID].Revision, "routes": routes})
		if err != nil {
			return err
		}
		if err := json.Unmarshal(encoded, &previous); err != nil {
			return err
		}
		if j.persistGateway == nil {
			return errors.New("JENKINS_GATEWAY_RECOVERY_REQUIRED")
		}
		if err := j.persistGateway(ctx, previous); err != nil {
			return err
		}
		j.binding["gatewayPrevious"] = previous
	}
	_, err = provider.SyncRoutes(ctx, gateway.RouteBatch{ApplicationID: spec.ApplicationID, Revision: spec.Revision, ExpectedRevision: stringValue(previous["revision"]), Routes: []gateway.RouteSpec{spec}})
	return err
}

func removeJenkinsGateway(ctx context.Context, j *jenkinsAccessRemote) error {
	release, err := lockGatewayMutation(ctx, j.gateway)
	if err != nil {
		return err
	}
	defer release()
	if instanceID := stringValue(j.binding["gatewayInstanceId"]); instanceID != "" && tinySLBSocket(j.route.Gateway) != pluginRemoteRoot(domain.Object{"id": instanceID})+"/rpc/plugin.sock" {
		return errors.New("GATEWAY_INSTANCE_CHANGED")
	}
	if tinySLBSocket(j.route.Gateway) != "" {
		provider, err := remoteGatewayProvider(j.gateway, j.route.Gateway)
		if err != nil {
			return err
		}
		if err := removeJenkinsGatewayRoute(ctx, provider, j); err != nil {
			return err
		}
	}
	return removeLegacyJenkinsGateway(ctx, j)
}

func removeJenkinsGatewayRoute(ctx context.Context, provider gateway.GatewayProvider, j *jenkinsAccessRemote) error {
	current, err := provider.Status(ctx)
	if err != nil {
		return err
	}
	id, owner := stringValue(j.route.Route["id"]), j.route.ApplicationID
	active, exists := providerRoute(current, owner, id)
	if !exists {
		return nil
	}
	if active.Revision != j.route.Revision {
		return errors.New("GATEWAY_REVISION_CONFLICT")
	}
	if j.restoreGateway {
		previous := objectMapFromAny(j.binding["gatewayPrevious"])
		if len(previous) == 0 {
			return errors.New("JENKINS_GATEWAY_RECOVERY_REQUIRED")
		}
		encoded, err := json.Marshal(previous["routes"])
		if err != nil {
			return err
		}
		var routes []gateway.RouteSpec
		if err := json.Unmarshal(encoded, &routes); err != nil {
			return err
		}
		if len(routes) > 0 {
			_, err = provider.SyncRoutes(ctx, gateway.RouteBatch{ApplicationID: owner, Revision: stringValue(previous["revision"]), ExpectedRevision: j.route.Revision, Routes: routes})
			return err
		}
	}
	_, err = provider.RemoveRoute(ctx, gateway.RouteKey{ApplicationID: owner, ID: id}, j.route.Revision)
	return err
}
