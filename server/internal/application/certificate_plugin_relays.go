package application

import (
	"context"
	"errors"
	"net"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
	"golang.org/x/crypto/ssh"
)

func certificatePluginOnServer(state domain.State, serverID string) domain.Object {
	for _, instance := range state.PluginInstances {
		if instance["pluginId"] == "iquops-cert" && instance["serverId"] == serverID && instance["status"] == "running" {
			return instance
		}
	}
	return nil
}

// 每个入口只信任获准证书的签发者公钥；私钥和 SSH 凭据不会分发到其他插件。
func (r *Runtime) prepareCertificateRelays(ctx context.Context, state domain.State, ownerClient *ssh.Client, owner PluginExecutionInput, certificate domain.Object, serverIDs []string) error {
	identity, err := pluginRPC(ctx, ownerClient, owner, "certificate.relay_identity", domain.Object{})
	if err != nil {
		return err
	}
	ownerCluster := ""
	for _, serverID := range serverIDs {
		if serverID == owner.Server["id"] {
			continue
		}
		if ownerCluster == "" {
			ownerCluster, err = remoteOutput(ctx, ownerClient, "docker info --format '{{.Swarm.Cluster.ID}}'")
			if err != nil || strings.TrimSpace(ownerCluster) == "" {
				return errors.New("CERTIFICATE_SWARM_CLUSTER_REQUIRED")
			}
		}
		if err = r.configureCertificateRelay(ctx, state, ownerClient, owner, certificate, serverID, strings.TrimSpace(ownerCluster), identity); err != nil {
			return err
		}
	}
	return nil
}

func (r *Runtime) configureCertificateRelay(ctx context.Context, state domain.State, ownerClient *ssh.Client, owner PluginExecutionInput, certificate domain.Object, serverID, cluster string, identity domain.Object) error {
	if err := r.ensureNoSwarmMaintenance(ctx, serverID); err != nil {
		return err
	}
	server, instance := findObject(state.Servers, serverID), certificatePluginOnServer(state, serverID)
	if server == nil || instance == nil || tinySLBSocket(server) == "" {
		return errors.New("CERTIFICATE_GATEWAY_RELAY_REQUIRED")
	}
	key, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, server, key)
	if err != nil {
		return errors.New("CERTIFICATE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	actual, err := remoteOutput(ctx, client, "docker info --format '{{.Swarm.Cluster.ID}}'")
	if err != nil || strings.TrimSpace(actual) != cluster {
		return errors.New("CERTIFICATE_SWARM_CLUSTER_MISMATCH")
	}
	peer := PluginExecutionInput{Instance: instance, Server: server, Manifest: plugins.Manifest{ID: "iquops-cert"}}
	if err = assertPluginOwnership(ctx, client, peer); err != nil {
		return err
	}
	if err = r.assertCertificateLegacyOwnerStopped(ctx, client); err != nil {
		return err
	}
	grant := domain.Object{"ownerId": owner.Instance["id"], "certificateId": certificate["id"], "certificatePEM": identity["certificatePEM"], "domains": objectStringSlice(certificate["domains"])}
	if _, err = pluginRPC(ctx, client, peer, "certificate.relay_grant", grant); err != nil {
		return err
	}
	peerIdentity, err := pluginRPC(ctx, client, peer, "certificate.relay_identity", domain.Object{})
	if err != nil {
		return err
	}
	httpAddress, httpsAddress, err := certificateGatewayAddresses(server, r.Config.TraefikHTTPPort, r.Config.TraefikHTTPSPort)
	if err != nil {
		return err
	}
	_, err = pluginRPC(ctx, ownerClient, owner, "certificate.add_gateway", domain.Object{"id": serverID, "socket": "", "httpAddress": httpAddress, "httpsAddress": httpsAddress, "relayAddress": certificateResponderAlias(server) + ":9181", "relayCertificatePEM": peerIdentity["certificatePEM"]})
	return err
}

// 核验每个明确入口，避免 Swarm VIP 把探针转发到其他节点。
func certificateGatewayAddresses(server domain.Object, httpPort, httpsPort int) (string, string, error) {
	host := strings.TrimSpace(stringValue(server["publicHost"]))
	if host == "" || strings.ContainsAny(host, "/\r\n\x00") {
		return "", "", errors.New("CERTIFICATE_GATEWAY_ADDRESS_REQUIRED")
	}
	httpPort = traefikExternalPort(server, "http", httpPort, httpsPort)
	httpsPort = traefikExternalPort(server, "https", httpPort, httpsPort)
	if httpPort < 1 || httpPort > 65535 || httpsPort < 1 || httpsPort > 65535 {
		return "", "", errors.New("CERTIFICATE_GATEWAY_ADDRESS_REQUIRED")
	}
	return net.JoinHostPort(host, strconv.Itoa(httpPort)), net.JoinHostPort(host, strconv.Itoa(httpsPort)), nil
}
