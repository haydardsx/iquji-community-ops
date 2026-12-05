package gateway

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

func (d *TraefikDriver) client(host string, secure bool) *http.Client {
	address := d.HTTPAddress
	if address == "" {
		address = "127.0.0.1:80"
	}
	if secure {
		address = d.HTTPSAddress
		if address == "" {
			address = "127.0.0.1:443"
		}
	}
	tlsConfig := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host}
	if secure {
		if raw, err := os.ReadFile(filepath.Join(d.DynamicDir, "certificate-"+marker(host)+".yml")); err == nil {
			if fingerprint, err := certificateConfigFingerprint(raw); err == nil {
				tlsConfig = pinnedCertificateTLS(host, fingerprint)
			}
		}
	}
	return &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true, TLSClientConfig: tlsConfig, DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}}}
}
func (d *TraefikDriver) verifySnapshot(ctx context.Context, s Snapshot) error {
	return retry(ctx, func() error {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://tinyslb.internal.invalid/.iquops/snapshot", nil)
		if err != nil {
			return err
		}
		response, err := d.client("tinyslb.internal.invalid", false).Do(request)
		if err != nil {
			return errors.New("GATEWAY_ACCESS_NOT_VERIFIED")
		}
		_ = response.Body.Close()
		if response.Header.Get("X-IQuOps-Snapshot") != snapshotRevision(s) {
			return errors.New("GATEWAY_REVISION_NOT_LOADED")
		}
		for key, route := range s.Routes {
			// 未变更应用只校验整份配置标识，避免它的业务故障阻断其他应用发布。
			if d.previous != nil && equalRoute(d.previous.Routes[key], route) {
				continue
			}
			for _, domain := range route.Domains {
				for _, rule := range route.Rules {
					for _, secure := range []bool{false, true} {
						if !routeEntrypoint(route, domain, secure) {
							continue
						}
						scheme := "http"
						if secure {
							scheme = "https"
						}
						u := url.URL{Scheme: scheme, Host: domain.Name, Path: rule.Path}
						expected, expectedDomain := effectiveProbeRoute(s, domain.Name, rule.Path, secure)
						req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
						if err != nil {
							return err
						}
						response, err := d.client(domain.Name, secure).Do(req)
						if err != nil {
							return errors.New("GATEWAY_ACCESS_NOT_VERIFIED")
						}
						_ = response.Body.Close()
						if response.StatusCode >= 500 && expected.Redirect == nil && d.previous != nil {
							healthy := false
							for _, target := range effectiveTargets(s, expected) {
								healthy = healthy || (target.State == "active" && target.Weight > 0 && s.Targets[healthKey(expected.ApplicationID, target)].Healthy)
							}
							if healthy {
								return errors.New("GATEWAY_ACCESS_UNAVAILABLE")
							}
						}
						mark := expected.Marker
						if mark == "" {
							mark = marker(expected.ID)
						}
						if response.Header.Get("X-IQuOps-Route") != mark+":"+expected.Revision {
							return errors.New("GATEWAY_REVISION_NOT_LOADED")
						}
						if !verifyRedirectResponse(expected, expectedDomain, &u, response) {
							return errors.New("GATEWAY_ACCESS_NOT_VERIFIED")
						}
					}
				}
			}
		}
		return nil
	})
}

func verifyRedirectResponse(route RouteSpec, domain Domain, request *url.URL, response *http.Response) bool {
	redirect := route.Redirect
	if redirect == nil && domain.Upgrade && request.Scheme == "http" {
		redirect = &Redirect{Scheme: "https", TargetHost: domain.Name, Permanent: true}
	}
	if redirect == nil {
		return true
	}
	host := redirect.TargetHost
	if redirect.TargetPort > 0 {
		host = net.JoinHostPort(host, itoa(redirect.TargetPort))
	}
	status := http.StatusFound
	if redirect.Permanent {
		status = http.StatusMovedPermanently
	}
	return response.StatusCode == status && response.Header.Get("Location") == redirect.Scheme+"://"+host+request.RequestURI()
}
