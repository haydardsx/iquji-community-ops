package certplugin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
)

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}
type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// Daemon 将管理接口限制到实例 Unix socket，HTTP listener 只服务 challenge。
type Daemon struct {
	mu        sync.RWMutex
	configMu  sync.Mutex
	root      string
	binder    Binder
	manager   *Manager
	relay     *Relay
	config    Config
	ctx       context.Context
	cancel    context.CancelFunc
	started   bool
	runCancel context.CancelFunc
	runDone   chan struct{}
}

func NewDaemon(ctx context.Context, root string, binder Binder) (*Daemon, error) {
	ctx, cancel := context.WithCancel(ctx)
	d := &Daemon{root: root, binder: binder, ctx: ctx, cancel: cancel}
	relay, err := NewRelay(root, func() (Gateway, error) {
		d.mu.RLock()
		defer d.mu.RUnlock()
		for _, gateway := range d.config.Gateways {
			if gateway.RelayAddress == "" {
				return gateway, nil
			}
		}
		return Gateway{}, errors.New("CERTIFICATE_GATEWAY_REQUIRED")
	})
	if err != nil {
		cancel()
		return nil, err
	}
	d.relay = relay
	relay.statuses = func() []Status {
		d.mu.RLock()
		manager := d.manager
		d.mu.RUnlock()
		if manager != nil {
			return manager.Statuses()
		}
		return nil
	}
	d.binder = relayBinder{local: binder, relay: relay}
	data, err := os.ReadFile(filepath.Join(root, "config.json"))
	if os.IsNotExist(err) {
		return d, nil
	}
	if err != nil {
		cancel()
		return nil, err
	}
	var config Config
	if err = strictDecode(data, &config); err != nil {
		cancel()
		return nil, err
	}
	if err = d.configure(config); err != nil {
		cancel()
		return nil, err
	}
	d.start()
	return d, nil
}

func (d *Daemon) Close() {
	d.cancel()
	d.configMu.Lock()
	defer d.configMu.Unlock()
	d.mu.RLock()
	manager, done := d.manager, d.runDone
	d.mu.RUnlock()
	if done != nil {
		<-done
	}
	if manager != nil {
		_ = manager.Close()
	}
}

func (d *Daemon) configure(config Config) error {
	d.configMu.Lock()
	defer d.configMu.Unlock()
	return d.configureLocked(config)
}

func (d *Daemon) configureLocked(config Config) error {
	d.mu.RLock()
	manager, previous := d.manager, d.config
	d.mu.RUnlock()
	if manager != nil {
		// CA 配置和升级只携带本机入口，已授权 relay 必须保留到显式迁移。
		config.Gateways = slices.Clone(config.Gateways)
		for _, gateway := range previous.Gateways {
			if gateway.RelayAddress != "" && !slices.ContainsFunc(config.Gateways, func(g Gateway) bool { return g.ID == gateway.ID }) {
				config.Gateways = append(config.Gateways, gateway)
			}
		}
		if reflect.DeepEqual(config, previous) {
			return nil
		}
		// 等待签发操作时不得持有 HTTP responder 所需的读写锁。
		if err := manager.Reconfigure(config); err != nil {
			return err
		}
		d.mu.Lock()
		d.config = manager.config
		d.mu.Unlock()
		return nil
	}
	m, err := New(d.root, config, d.binder)
	if err != nil {
		return err
	}
	m.relay = d.relay
	data, _ := json.Marshal(config)
	if err = atomicPrivate(filepath.Join(d.root, "config.json"), data); err != nil {
		m.Close()
		return err
	}
	d.mu.Lock()
	d.manager, d.config = m, m.config
	d.mu.Unlock()
	return nil
}

func (d *Daemon) start() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.manager != nil && !d.started {
		d.started = true
		runCtx, cancel := context.WithCancel(d.ctx)
		d.runCancel = cancel
		d.runDone = make(chan struct{})
		manager, done := d.manager, d.runDone
		go func() { defer close(done); manager.Run(runCtx) }()
	}
}

func (d *Daemon) ChallengeHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, ChallengePrefix) {
			host := r.Host
			if value, _, err := net.SplitHostPort(host); err == nil {
				host = value
			}
			if value, ok := d.relay.Challenge(host, strings.TrimPrefix(r.URL.Path, ChallengePrefix)); ok {
				w.Header().Set("Content-Type", "text/plain")
				_, _ = io.WriteString(w, value)
				return
			}
		}
		d.mu.RLock()
		m := d.manager
		d.mu.RUnlock()
		if m == nil {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		m.ChallengeHandler().ServeHTTP(w, r)
	})
}

func (d *Daemon) RPCHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/rpc" {
			http.NotFound(w, r)
			return
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		var req rpcRequest
		if err != nil || strictDecode(data, &req) != nil || req.JSONRPC != "2.0" || len(req.ID) == 0 {
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		result, err := d.invoke(r.Context(), req.Method, req.Params)
		response := map[string]any{"jsonrpc": "2.0", "id": req.ID}
		if err != nil {
			response["error"] = rpcError{Code: -32000, Message: safeRPCError(err)}
		} else {
			response["result"] = result
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(response)
	})
}

func (d *Daemon) invoke(ctx context.Context, method string, params json.RawMessage) (any, error) {
	if strings.HasPrefix(method, "certificate.handover_") {
		return d.invokeHandover(ctx, method, params)
	}
	if strings.HasPrefix(method, "certificate.relay_") || method == "certificate.add_gateway" || method == "certificate.release" {
		return d.invokeRelay(ctx, method, params)
	}
	switch method {
	case "plugin.handshake":
		var input struct {
			ProtocolVersion int `json:"protocolVersion"`
		}
		if strictDecode(params, &input) != nil || input.ProtocolVersion != ProtocolVersion {
			return nil, errors.New("PLUGIN_PROTOCOL_UNSUPPORTED")
		}
		return map[string]any{"id": "iquops-cert", "version": "1.0.0", "protocolVersion": ProtocolVersion}, nil
	case "plugin.configure":
		var input struct {
			Config      Config          `json:"config"`
			EAB         *EABCredentials `json:"eab,omitempty"`
			Permissions []string        `json:"permissions"`
		}
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		input.Config.EAB = input.EAB
		d.configMu.Lock()
		defer d.configMu.Unlock()
		d.mu.RLock()
		previousGateways := slices.Clone(d.config.Gateways)
		d.mu.RUnlock()
		// 用户配置更新保留已通过独立宿主授权登记的远端入口。
		for _, gateway := range previousGateways {
			if gateway.RelayAddress != "" && !slices.ContainsFunc(input.Config.Gateways, func(value Gateway) bool { return value.ID == gateway.ID }) {
				input.Config.Gateways = append(input.Config.Gateways, gateway)
			}
		}
		if err := d.configureLocked(input.Config); err != nil {
			return nil, err
		}
		return map[string]any{"configured": true}, nil
	case "plugin.start":
		d.start()
		return map[string]any{"started": true}, nil
	case "plugin.stop":
		d.mu.Lock()
		if d.runCancel != nil {
			d.runCancel()
		}
		done := d.runDone
		d.mu.Unlock()
		if done != nil {
			select {
			case <-done:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		d.mu.Lock()
		d.started = false
		d.mu.Unlock()
		return map[string]any{"stopped": true}, nil
	case "plugin.health":
		d.mu.RLock()
		configured := d.manager != nil
		d.mu.RUnlock()
		status := "unconfigured"
		if configured {
			status = "healthy"
		}
		return map[string]any{"status": status}, nil
	case "certificate.status":
		d.mu.RLock()
		m := d.manager
		d.mu.RUnlock()
		if m == nil {
			return nil, errors.New("CERTIFICATE_PLUGIN_NOT_CONFIGURED")
		}
		return map[string]any{"certificates": m.Statuses()}, nil
	case "certificate.adopt":
		d.mu.RLock()
		m := d.manager
		d.mu.RUnlock()
		if m == nil {
			return nil, errors.New("CERTIFICATE_PLUGIN_NOT_CONFIGURED")
		}
		var input Adoption
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		return m.Adopt(ctx, input)
	case "certificate.ensure", "certificate.request":
		d.mu.RLock()
		m := d.manager
		d.mu.RUnlock()
		if m == nil {
			return nil, errors.New("CERTIFICATE_PLUGIN_NOT_CONFIGURED")
		}
		var input Request
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		if method == "certificate.request" {
			d.start()
			return m.Request(input)
		}
		return m.Ensure(ctx, input)
	case "plugin.invoke":
		var input struct {
			Action    string          `json:"action"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if strictDecode(params, &input) != nil {
			return nil, errors.New("PLUGIN_INPUT_INVALID")
		}
		if input.Action == "status" {
			return d.invoke(ctx, "certificate.status", input.Arguments)
		}
		if input.Action == "request" {
			return d.invoke(ctx, "certificate.request", input.Arguments)
		}
		return nil, errors.New("CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED")
	default:
		return nil, errors.New("CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED")
	}
}

func strictDecode(data []byte, value any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(value); err != nil {
		return err
	}
	if dec.Decode(new(any)) != io.EOF {
		return errors.New("PLUGIN_INPUT_INVALID")
	}
	return nil
}

func safeRPCError(err error) string {
	code := err.Error()
	for _, prefix := range []string{"CERTIFICATE_", "PLUGIN_"} {
		if len(code) < 100 && bytes.HasPrefix([]byte(code), []byte(prefix)) {
			valid := true
			for _, ch := range code {
				if !(ch == '_' || ch >= 'A' && ch <= 'Z') {
					valid = false
				}
			}
			if valid {
				return code
			}
		}
	}
	return "CERTIFICATE_OPERATION_FAILED"
}

func ServeUnix(ctx context.Context, socket string, handler http.Handler) error {
	if err := os.MkdirAll(filepath.Dir(socket), 0700); err != nil {
		return err
	}
	if info, err := os.Lstat(socket); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return errors.New("PLUGIN_SOCKET_CONFLICT")
		}
		if conn, e := net.DialTimeout("unix", socket, time.Second); e == nil {
			conn.Close()
			return errors.New("PLUGIN_SOCKET_IN_USE")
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
	defer os.Remove(socket)
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	go func() { <-ctx.Done(); _ = server.Close() }()
	err = server.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
