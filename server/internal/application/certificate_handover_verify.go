package application

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"net/url"
	"reflect"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func verifyHandoverGatewayHealth(status gateway.Status) error {
	if status.Driver != "traefik" || status.LastError != "" {
		return errors.New("CERTIFICATE_HANDOVER_GATEWAY_UNHEALTHY")
	}
	for _, route := range status.Routes {
		if route.Redirect != nil {
			continue
		}
		ready := false
		for _, target := range status.RouteTargets(route) {
			health, ok := status.TargetHealth(route.ApplicationID, target)
			if target.State == "active" && target.Weight > 0 && ok && health.Healthy && time.Since(health.ObservedAt) < 30*time.Second {
				ready = true
			}
		}
		if !ready {
			return errors.New("CERTIFICATE_HANDOVER_BACKEND_UNHEALTHY")
		}
	}
	return nil
}

func waitHandoverGateway(ctx context.Context, client *ssh.Client, r *Runtime, p certificateHandoverPlan, provider gateway.GatewayProvider, before gateway.Status, fingerprints map[string]string) error {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if _, err := handoverRemote(ctx, client, "verify_stopped", domain.Object{"service": r.Config.TraefikService}); err == nil {
			current, err := provider.Status(ctx)
			if err == nil && reflect.DeepEqual(before.Routes, current.Routes) && verifyHandoverGatewayHealth(current) == nil && verifyHandoverHTTP(ctx, client, p.server, current, fingerprints) == nil {
				authority, _ := certificateAuthorityConfig(objectMapFromAny(p.instance["config"]))
				_, err = pluginRPC(ctx, client, p.pluginInput(), "certificate.handover_preflight", domain.Object{"requests": p.requests(), "directoryUrl": authority.DirectoryURL, "email": authority.Email})
				if err == nil {
					return nil
				}
			}
		}
		select {
		case <-ctx.Done():
			return errors.New("CERTIFICATE_HANDOVER_VERIFICATION_FAILED")
		case <-ticker.C:
		}
	}
}

// Host/SNI 沿真实入口核对原证书指纹，同时核对已发布路由标识与业务响应。
func verifyHandoverHTTP(ctx context.Context, client *ssh.Client, server domain.Object, status gateway.Status, fingerprints map[string]string) error {
	httpAddress, httpsAddress, err := certificateGatewayAddresses(server, 80, 443)
	if err != nil {
		return err
	}
	for _, route := range status.Routes {
		for _, host := range route.Domains {
			for _, rule := range route.Rules {
				scheme, address := "http", httpAddress
				if host.TLS {
					scheme, address = "https", httpsAddress
				}
				expected := fingerprints[host.Name]
				tlsConfig := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host.Name}
				if host.TLS && expected != "" {
					tlsConfig.InsecureSkipVerify = true
					tlsConfig.VerifyConnection = func(state tls.ConnectionState) error {
						if len(state.PeerCertificates) == 0 {
							return errors.New("CERTIFICATE_FINGERPRINT_MISMATCH")
						}
						leaf := state.PeerCertificates[0]
						sum := sha256.Sum256(leaf.Raw)
						if hex.EncodeToString(sum[:]) != expected || leaf.VerifyHostname(host.Name) != nil || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) {
							return errors.New("CERTIFICATE_FINGERPRINT_MISMATCH")
						}
						return nil
					}
				}
				transport := &http.Transport{Proxy: nil, DisableKeepAlives: true, TLSClientConfig: tlsConfig, DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
					return client.DialContext(ctx, network, address)
				}}
				httpClient := &http.Client{Transport: transport, Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
				u := url.URL{Scheme: scheme, Host: host.Name, Path: rule.Path}
				request, _ := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
				response, callErr := httpClient.Do(request)
				transport.CloseIdleConnections()
				if callErr != nil {
					return errors.New("CERTIFICATE_HANDOVER_ROUTE_UNAVAILABLE")
				}
				response.Body.Close()
				marker := route.Marker
				if marker == "" {
					sum := sha256.Sum256([]byte(route.ID))
					marker = hex.EncodeToString(sum[:12])
				}
				if response.StatusCode >= 500 || response.Header.Get("X-IQuOps-Route") != marker+":"+route.Revision {
					return errors.New("CERTIFICATE_HANDOVER_ROUTE_UNAVAILABLE")
				}
			}
		}
	}
	return nil
}
