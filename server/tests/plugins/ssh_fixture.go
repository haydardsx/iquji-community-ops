package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// 该 SSH fixture 仅监听隔离 daemon 容器内回环地址，并只执行当前测试实例的安装命令。
type installerSSH struct {
	listener net.Listener
	mu       sync.RWMutex
	instance string
}

func (s *installerSSH) setInstance(id string) { s.mu.Lock(); s.instance = id; s.mu.Unlock() }
func startInstallerSSH(ctx context.Context) (*installerSSH, domain.Object, string, error) {
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, nil, "", err
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		return nil, nil, "", err
	}
	block, err := ssh.MarshalPrivateKey(key, "isolated-plugin-acceptance")
	if err != nil {
		return nil, nil, "", err
	}
	config := &ssh.ServerConfig{PublicKeyCallback: func(_ ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
		if !bytes.Equal(k.Marshal(), signer.PublicKey().Marshal()) {
			return nil, errors.New("只允许本次测试密钥")
		}
		return nil, nil
	}}
	config.AddHostKey(signer)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, nil, "", err
	}
	fixture := &installerSSH{listener: listener}
	go func() { <-ctx.Done(); listener.Close() }()
	go func() {
		for {
			conn, e := listener.Accept()
			if e != nil {
				return
			}
			go fixture.serve(ctx, conn, config)
		}
	}()
	server := domain.Object{"id": "server-plugin-acceptance", "name": "隔离插件验收", "publicHost": "127.0.0.1", "port": listener.Addr().(*net.TCPAddr).Port, "username": "root", "sshHostFingerprint": ssh.FingerprintSHA256(signer.PublicKey()), "secretAssetIds": []string{"acceptance-key"}}
	domain.NormalizeServerConnections([]domain.Object{server})
	return fixture, server, string(pem.EncodeToMemory(block)), nil
}
func (s *installerSSH) serve(ctx context.Context, conn net.Conn, config *ssh.ServerConfig) {
	defer conn.Close()
	server, channels, requests, err := ssh.NewServerConn(conn, config)
	if err != nil {
		return
	}
	defer server.Close()
	go ssh.DiscardRequests(requests)
	for channel := range channels {
		if channel.ChannelType() != "session" {
			channel.Reject(ssh.Prohibited, "验收仅允许 exec")
			continue
		}
		stream, requests, err := channel.Accept()
		if err != nil {
			return
		}
		go func() {
			defer stream.Close()
			for request := range requests {
				if request.Type != "exec" {
					request.Reply(false, nil)
					continue
				}
				var payload struct{ Command string }
				if ssh.Unmarshal(request.Payload, &payload) != nil || !s.allowed(payload.Command) {
					fmt.Fprintln(os.Stderr, "测试 SSH 拒绝命令", payload.Command)
					request.Reply(false, nil)
					return
				}
				request.Reply(true, nil)
				command := exec.CommandContext(ctx, "/bin/sh", "-c", payload.Command)
				command.Stdin = stream
				command.Stdout = stream
				var failure bytes.Buffer
				command.Stderr = io.MultiWriter(stream.Stderr(), &failure)
				status := uint32(0)
				if command.Run() != nil {
					fmt.Fprintln(os.Stderr, "测试 SSH 命令失败", payload.Command, failure.String())
					status = 1
				}
				stream.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{status}))
				return
			}
		}()
	}
}
func (s *installerSSH) allowed(command string) bool {
	s.mu.RLock()
	id := s.instance
	s.mu.RUnlock()
	if id == "" {
		return false
	}
	normalized := strings.ReplaceAll(command, "'", "")
	if normalized == "uname -m" || strings.HasPrefix(normalized, "docker info --format ") || strings.HasPrefix(normalized, "docker node inspect ") && strings.HasSuffix(normalized, " --format {{.ManagerStatus.Addr}}") {
		return true
	}
	service := "iquops-plugin-" + strings.ReplaceAll(id, "_", "-")
	if strings.Contains(normalized, "docker service ") {
		return strings.Contains(normalized, service) && !strings.Contains(normalized, "docker service ls --format")
	}
	if strings.HasPrefix(normalized, "docker image inspect iquops-builtin-iquops-plugin-host:") {
		return true
	}
	root := "/opt/iquops/plugins/" + id
	if !strings.Contains(normalized, root) {
		return false
	}
	for _, part := range strings.Fields(normalized) {
		if strings.Contains(part, "/opt/iquops/plugins/") && !strings.Contains(part, root) {
			return false
		}
	}
	return true
}

// 固定测试镜像缺少 curl；此兼容入口只实现安装器使用的 Unix RPC 参数，不修改生产命令。
func fixtureCurl() error {
	socket := ""
	for i, arg := range os.Args {
		if arg == "--unix-socket" && i+1 < len(os.Args) {
			socket = os.Args[i+1]
		}
	}
	if !strings.HasPrefix(socket, "/opt/iquops/plugins/plugin_") || !strings.HasSuffix(socket, "/rpc/plugin.sock") {
		return errors.New("测试 curl socket 越界")
	}
	client := &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
	request, err := http.NewRequest(http.MethodPost, "http://localhost/rpc", os.Stdin)
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return fmt.Errorf("RPC %d", response.StatusCode)
	}
	_, err = io.Copy(os.Stdout, response.Body)
	return err
}
func fixtureDocker(args ...string) ([]byte, error) {
	return exec.Command("docker", args...).CombinedOutput()
}
func inspectInstalledService(id string, replicas int, image string) error {
	raw, err := fixtureDocker("service", "inspect", "iquops-plugin-"+strings.ReplaceAll(id, "_", "-"))
	if err != nil {
		return fmt.Errorf("检查服务: %s %w", raw, err)
	}
	var services []struct {
		Spec struct {
			Labels       map[string]string
			Mode         struct{ Replicated struct{ Replicas int } }
			TaskTemplate struct {
				ContainerSpec struct {
					Image  string
					Mounts []struct{ Source, Target string }
				}
			}
		}
	}
	if err = json.Unmarshal(raw, &services); err != nil {
		return err
	}
	if len(services) != 1 {
		return errors.New("测试服务数量不正确")
	}
	spec := services[0].Spec
	if spec.Mode.Replicated.Replicas != replicas || spec.Labels["iquops.plugin-instance"] != id || spec.TaskTemplate.ContainerSpec.Image != image {
		return fmt.Errorf("服务声明未生效: replicas=%d image=%s", spec.Mode.Replicated.Replicas, spec.TaskTemplate.ContainerSpec.Image)
	}
	for _, mount := range spec.TaskTemplate.ContainerSpec.Mounts {
		if !strings.HasPrefix(mount.Source, filepath.Join("/opt/iquops/plugins", id)+"/") || mount.Source == "/var/run/docker.sock" {
			return errors.New("外部插件出现越界挂载")
		}
	}
	return nil
}
