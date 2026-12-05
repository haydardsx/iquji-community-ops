package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/certplugin"
)

type process struct {
	command *exec.Cmd
	log     *os.File
}

func launch(name string, args []string, env ...string) (*process, error) {
	log, err := os.OpenFile("/data/"+name+".log", os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return nil, err
	}
	binary := "/cert-plugin"
	if len(args) > 0 {
		binary = "/tinyslb"
	}
	c := exec.Command(binary, args...)
	c.Env = append(os.Environ(), env...)
	c.Stdout = log
	c.Stderr = log
	if err = c.Start(); err != nil {
		log.Close()
		return nil, err
	}
	return &process{c, log}, nil
}
func (p *process) stop() error {
	if p == nil {
		return nil
	}
	_ = p.command.Process.Signal(syscall.SIGTERM)
	err := p.command.Wait()
	_ = p.log.Close()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) && exit.ExitCode() == -1 {
			return nil
		}
	}
	return err
}
func waitFor(f func() error) error {
	deadline := time.Now().Add(35 * time.Second)
	var err error
	for time.Now().Before(deadline) {
		if err = f(); err == nil {
			return nil
		}
		time.Sleep(200 * time.Millisecond)
	}
	return err
}
func call(socket, method string, params, result any) error {
	data, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": "acceptance", "method": method, "params": params})
	if err != nil {
		return err
	}
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: time.Second}).DialContext(ctx, "unix", socket)
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 90 * time.Second}
	response, err := client.Post("http://localhost/rpc", "application/json", bytes.NewReader(data))
	if err != nil {
		return err
	}
	defer response.Body.Close()
	var envelope struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err = json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return err
	}
	if envelope.Error != nil {
		return errors.New(envelope.Error.Message)
	}
	if result != nil {
		return json.Unmarshal(envelope.Result, result)
	}
	return nil
}
func startGateway(id string) (*process, error) {
	root := "/data/" + id
	p, err := launch("gateway-"+id, []string{"--socket", root + "/gateway.sock", "--state-dir", root + "/gateway", "--dynamic-dir", root + "/dynamic", "--certificate-dir", root + "/certificates", "--challenge-url", "http://certificate-runner:" + map[string]string{"one": "9180", "two": "9280"}[id], "--http-address", "gateway-" + id + ":80", "--https-address", "gateway-" + id + ":443"})
	if err != nil {
		return nil, err
	}
	err = waitFor(func() error { return call(root+"/gateway.sock", "gateway.status", map[string]any{}, nil) })
	if err != nil {
		_ = p.stop()
		return nil, err
	}
	return p, nil
}
func startCertificate(id string) (*process, error) {
	root := "/data/" + id
	p, err := launch("cert-"+id, nil, "IQUOPS_PLUGIN_DATA="+root+"/plugin", "IQUOPS_PLUGIN_SOCKET="+root+"/cert.sock", "IQUOPS_CERT_HTTP_ADDRESS=:"+map[string]string{"one": "9180", "two": "9280"}[id], "IQUOPS_CERT_RELAY_ADDRESS=:"+map[string]string{"one": "9181", "two": "9281"}[id], "SSL_CERT_FILE=/data/authority.crt")
	if err != nil {
		return nil, err
	}
	err = waitFor(func() error { return call(root+"/cert.sock", "plugin.health", map[string]any{}, nil) })
	if err != nil {
		_ = p.stop()
		return nil, err
	}
	return p, nil
}
func localGateway(id string) certplugin.Gateway {
	return certplugin.Gateway{ID: id, Socket: "/data/" + id + "/gateway.sock", HTTPAddress: "gateway-" + id + ":80", HTTPSAddress: "gateway-" + id + ":443"}
}
func configure(id string, gateways []certplugin.Gateway) error {
	return call("/data/"+id+"/cert.sock", "plugin.configure", map[string]any{"config": certplugin.Config{OwnerID: "owner_" + id, DirectoryURL: "https://certificate-runner:9443/directory", TermsAccepted: true, Gateways: gateways}, "permissions": []string{}}, nil)
}
func fingerprint(id, host string) (string, error) {
	c, err := tls.DialWithDialer(&net.Dialer{Timeout: 3 * time.Second}, "tcp", "gateway-"+id+":443", &tls.Config{MinVersion: tls.VersionTLS12, ServerName: host, InsecureSkipVerify: true})
	if err != nil {
		return "", err
	}
	defer c.Close()
	leaf := c.ConnectionState().PeerCertificates[0]
	if err = leaf.VerifyHostname(host); err != nil {
		return "", err
	}
	sum := sha256.Sum256(leaf.Raw)
	return hex.EncodeToString(sum[:]), nil
}
func expectFingerprint(host, expected string) error {
	for _, id := range []string{"one", "two"} {
		if err := waitFor(func() error {
			actual, err := fingerprint(id, host)
			if err != nil {
				return err
			}
			if actual != expected {
				return fmt.Errorf("入口 %s 指纹不一致", id)
			}
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}
func fingerprintPEM(cert, key []byte) (string, error) {
	pair, err := tls.X509KeyPair(cert, key)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(pair.Certificate[0])
	return hex.EncodeToString(sum[:]), nil
}
func status(id string) (certplugin.Status, error) {
	var result struct {
		Certificates []certplugin.Status `json:"certificates"`
	}
	err := call("/data/"+id+"/cert.sock", "certificate.status", map[string]any{}, &result)
	if err != nil {
		return certplugin.Status{}, err
	}
	if len(result.Certificates) != 1 {
		return certplugin.Status{}, errors.New("证书状态数量不正确")
	}
	return result.Certificates[0], nil
}
func privateJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	temp := path + ".tmp"
	if err = os.WriteFile(temp, data, 0600); err != nil {
		return err
	}
	return os.Rename(temp, path)
}
func advanceRenewal(id string, breakTLS bool) error {
	path := "/data/" + id + "/plugin/certificates.json"
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var records map[string]map[string]any
	if err = json.Unmarshal(raw, &records); err != nil {
		return err
	}
	for _, record := range records {
		s := record["status"].(map[string]any)
		s["expiresAt"] = time.Now().Add(29 * 24 * time.Hour)
		s["nextAttempt"] = time.Now().Add(-time.Minute)
	}
	if err = privateJSON(path, records); err != nil {
		return err
	}
	if breakTLS {
		path = "/data/" + id + "/plugin/config.json"
		raw, err = os.ReadFile(path)
		if err != nil {
			return err
		}
		var config certplugin.Config
		if err = json.Unmarshal(raw, &config); err != nil {
			return err
		}
		for i := range config.Gateways {
			if config.Gateways[i].ID == "two" {
				config.Gateways[i].HTTPSAddress = "certificate-runner:9444"
			}
		}
		return privateJSON(path, config)
	}
	return nil
}
func challengeBody(id, host, token string) (string, error) {
	request, err := http.NewRequest(http.MethodGet, "http://gateway-"+id+certplugin.ChallengePrefix+token+"?original=1", nil)
	if err != nil {
		return "", err
	}
	request.Host = host
	response, err := (&http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 4096))
	if err != nil || response.StatusCode != 200 {
		return "", fmt.Errorf("入口 %s challenge 状态 %d", id, response.StatusCode)
	}
	return string(body), nil
}
