// Package pluginsdk 提供外部插件使用的版本化 Unix socket RPC 服务。
package pluginsdk

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const ProtocolVersion = 1

type Object = map[string]any

type requestIDKey struct{}

// RequestID 在 Worker 重试时保持稳定，动作实现应按此标识恢复幂等结果。
func RequestID(ctx context.Context) string {
	value, _ := ctx.Value(requestIDKey{}).(string)
	return value
}

type Handler interface {
	Configure(context.Context, Object, []string) error
	Start(context.Context) error
	Stop(context.Context) error
	Health(context.Context) (Object, error)
	Invoke(context.Context, string, Object) (Object, error)
}

type Server struct {
	ID      string
	Version string
	Handler Handler
	mu      sync.Mutex
}

func (s *Server) Serve(ctx context.Context, socket string) error {
	if s.Handler == nil || s.ID == "" || s.Version == "" {
		return errors.New("插件服务缺少身份或处理器")
	}
	if err := os.MkdirAll(filepath.Dir(socket), 0700); err != nil {
		return err
	}
	if info, err := os.Lstat(socket); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return errors.New("插件 socket 路径已被普通文件占用")
		}
		if err = os.Remove(socket); err != nil {
			return err
		}
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer listener.Close()
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	server := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			stop, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = server.Shutdown(stop)
		case <-done:
		}
	}()
	if err = server.Serve(listener); errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || r.URL.Path != "/rpc" {
		http.NotFound(w, r)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var req struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      string          `json:"id"`
		Method  string          `json:"method"`
		Params  json.RawMessage `json:"params"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&req) != nil || decoder.Decode(new(any)) != io.EOF || req.JSONRPC != "2.0" || req.ID == "" {
		http.Error(w, "请求无效", 400)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	result, err := s.call(context.WithValue(r.Context(), requestIDKey{}, req.ID), req.Method, req.Params)
	response := Object{"jsonrpc": "2.0", "id": req.ID}
	if err != nil {
		response["error"] = Object{"code": -32000, "message": "插件操作失败"}
	} else {
		response["result"] = result
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(response)
}

func (s *Server) call(ctx context.Context, method string, raw json.RawMessage) (Object, error) {
	switch method {
	case "plugin.handshake":
		return Object{"id": s.ID, "version": s.Version, "protocolVersion": ProtocolVersion}, nil
	case "plugin.configure":
		var input struct {
			Config      Object   `json:"config"`
			Permissions []string `json:"permissions"`
		}
		if json.Unmarshal(raw, &input) != nil || input.Config == nil {
			return nil, errors.New("配置无效")
		}
		return Object{}, s.Handler.Configure(ctx, input.Config, input.Permissions)
	case "plugin.start":
		return Object{}, s.Handler.Start(ctx)
	case "plugin.stop":
		return Object{}, s.Handler.Stop(ctx)
	case "plugin.health":
		return s.Handler.Health(ctx)
	case "plugin.invoke":
		var input struct {
			Action    string `json:"action"`
			Arguments Object `json:"arguments"`
		}
		if json.Unmarshal(raw, &input) != nil || input.Action == "" || input.Arguments == nil {
			return nil, errors.New("动作无效")
		}
		return s.Handler.Invoke(ctx, input.Action, input.Arguments)
	default:
		return nil, errors.New("未声明的方法")
	}
}
