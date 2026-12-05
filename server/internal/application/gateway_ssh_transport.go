package application

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

// 部分 SSH 服务禁用 streamlocal 转发；仅在通道尚未建立时回退到固定 socket 的受控命令。
type gatewaySSHTransport struct {
	client      *ssh.Client
	socket      string
	direct      http.RoundTripper
	commandOnly atomic.Bool
}

func newGatewaySSHTransport(client *ssh.Client, socket string) *gatewaySSHTransport {
	return &gatewaySSHTransport{client: client, socket: socket, direct: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return client.DialContext(ctx, "unix", socket)
		},
	}}
}

func (t *gatewaySSHTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.Body != nil {
		defer request.Body.Close()
	}
	if request.Method != http.MethodPost || request.URL.Scheme != "http" || request.URL.Host != "unix" || request.URL.Path != "/rpc" || request.URL.RawQuery != "" || request.URL.User != nil || request.Body == nil {
		return nil, errors.New("GATEWAY_RPC_INVALID")
	}
	body, err := io.ReadAll(io.LimitReader(request.Body, gateway.MaxRPCBytes+1))
	if err != nil || len(body) > gateway.MaxRPCBytes {
		return nil, errors.New("GATEWAY_RPC_INVALID")
	}
	if !t.commandOnly.Load() {
		direct := request.Clone(request.Context())
		direct.Body = io.NopCloser(bytes.NewReader(body))
		response, err := t.direct.RoundTrip(direct)
		if err == nil {
			return response, nil
		}
		var denied *ssh.OpenChannelError
		// 响应读取失败、断连及其他不确定结果不得重发写请求。
		if !errors.As(err, &denied) || (denied.Reason != ssh.Prohibited && denied.Reason != ssh.UnknownChannelType) || request.Context().Err() != nil {
			return nil, err
		}
		t.commandOnly.Store(true)
	}
	return t.commandRoundTrip(request, body)
}

func (t *gatewaySSHTransport) commandRoundTrip(request *http.Request, body []byte) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(request.Context(), 4*time.Minute)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	session, err := t.client.NewSession()
	if err != nil {
		return nil, errors.New("GATEWAY_RPC_UNAVAILABLE")
	}
	defer session.Close()
	// 请求材料只走 stdin；禁用 curl 配置、代理和重定向，不写远端临时文件。
	command := "curl -q --silent --show-error --noproxy '*' --proto '=http' --connect-timeout 10 --max-time 240 --unix-socket " + shellQuote(t.socket) + " -H 'Content-Type: application/json' --data-binary @- --write-out '\\n%{http_code}' http://localhost/rpc"
	output := &gatewayRPCOutput{limit: gateway.MaxRPCBytes + 4}
	session.Stdin, session.Stdout, session.Stderr = bytes.NewReader(body), output, io.Discard
	done := make(chan error, 1)
	go func() { done <- session.Run(command) }()
	select {
	case err = <-done:
		if err != nil {
			return nil, errors.New("GATEWAY_RPC_UNAVAILABLE")
		}
	case <-ctx.Done():
		_ = session.Signal(ssh.SIGTERM)
		return nil, ctx.Err()
	}
	raw := output.Bytes()
	if output.exceeded || len(raw) < 4 || raw[len(raw)-4] != '\n' {
		return nil, errors.New("GATEWAY_RPC_RESPONSE_INVALID")
	}
	status, err := strconv.Atoi(string(raw[len(raw)-3:]))
	if err != nil || status < 100 || status > 599 {
		return nil, errors.New("GATEWAY_RPC_RESPONSE_INVALID")
	}
	return &http.Response{StatusCode: status, Status: strconv.Itoa(status) + " " + http.StatusText(status), Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(bytes.NewReader(raw[:len(raw)-4])), ContentLength: int64(len(raw) - 4), Request: request}, nil
}

// 超限响应只记录标志并丢弃多余字节，避免把远端输出无限累积到内存。
type gatewayRPCOutput struct {
	bytes.Buffer
	limit    int
	exceeded bool
}

func (b *gatewayRPCOutput) Write(p []byte) (int, error) {
	n := len(p)
	remaining := b.limit - b.Len()
	if len(p) > remaining {
		b.exceeded = true
		p = p[:remaining]
	}
	_, _ = b.Buffer.Write(p)
	return n, nil
}
