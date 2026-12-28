// 示例提供者只写实例自己的发布目录，通过 SDK 访问明确绑定的应用资料。
package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"unicode/utf8"

	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
)

type object = pluginsdk.Object

type release struct {
	RequestID     string `json:"requestId"`
	ApplicationID string `json:"applicationId"`
	DeploymentID  string `json:"deploymentId"`
	Name          string `json:"name"`
}

type state struct {
	Running     bool      `json:"running"`
	Permissions []string  `json:"permissions"`
	Releases    []release `json:"releases"`
}

type publisher struct {
	file string
	call func(context.Context, string, string, object) (object, error)
	state
}

func load(dir string) (*publisher, error) {
	if dir == "" {
		return nil, errors.New("未设置实例数据目录")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	p := &publisher{file: filepath.Join(dir, "catalog.json"), call: pluginsdk.HostFromEnvironment().Call}
	data, err := os.ReadFile(p.file)
	if os.IsNotExist(err) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return p, json.Unmarshal(data, &p.state)
}

// SDK 串行处理请求。幂等标识和发布记录在同一次原子替换中写入。
func (p *publisher) save(next state) error {
	f, err := os.CreateTemp(filepath.Dir(p.file), ".catalog-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = json.NewEncoder(f).Encode(next); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if err := os.Rename(f.Name(), p.file); err != nil {
		return err
	}
	p.state = next
	return nil
}

func (p *publisher) Configure(_ context.Context, config object, permissions []string) error {
	if len(config) > 0 {
		return errors.New("配置无效")
	}
	for _, permission := range permissions {
		if !slices.Contains([]string{"application-read", "publish", "resources-read"}, permission) {
			return errors.New("权限无效")
		}
	}
	next := p.state
	next.Permissions = slices.Clone(permissions)
	return p.save(next)
}

func (p *publisher) Start(context.Context) error {
	next := p.state
	next.Running = true
	return p.save(next)
}

func (p *publisher) Stop(context.Context) error {
	next := p.state
	next.Running = false
	return p.save(next)
}

func (p *publisher) Health(context.Context) (object, error) {
	if !p.Running {
		return object{"status": "stopped"}, nil
	}
	return object{"status": "healthy"}, nil
}

func (p *publisher) Invoke(ctx context.Context, action string, args object) (object, error) {
	if p.Running && action == "resources" && len(args) == 0 && slices.Contains(p.Permissions, "resources-read") {
		return p.summary(ctx)
	}
	if !p.Running || action != "publish" || !slices.Contains(p.Permissions, "publish") || !slices.Contains(p.Permissions, "application-read") {
		return nil, errors.New("操作未授权")
	}
	next := release{RequestID: pluginsdk.RequestID(ctx)}
	next.ApplicationID, _ = args["applicationId"].(string)
	next.DeploymentID, _ = args["deploymentId"].(string)
	next.Name, _ = args["name"].(string)
	if len(args) != 3 || next.RequestID == "" || next.ApplicationID == "" || strings.TrimSpace(next.DeploymentID) == "" ||
		strings.TrimSpace(next.Name) == "" || utf8.RuneCountInString(next.Name) > 120 || utf8.RuneCountInString(next.DeploymentID) > 120 {
		return nil, errors.New("发布参数无效")
	}

	result, err := p.call(ctx, "host.asset.read", "origin", object{})
	if err != nil {
		return nil, err
	}
	asset, _ := result["asset"].(object)
	if result["assetKind"] != "application" || asset["id"] != next.ApplicationID {
		return nil, errors.New("应用不在授权范围内")
	}
	for _, old := range p.Releases {
		if old.RequestID != next.RequestID && old.DeploymentID != next.DeploymentID {
			continue
		}
		if old.ApplicationID != next.ApplicationID || old.DeploymentID != next.DeploymentID || old.Name != next.Name {
			return nil, errors.New("请求或部署标识冲突")
		}
		return object{"deploymentId": old.DeploymentID}, nil
	}
	updated := p.state
	updated.Releases = append(updated.Releases, next)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := p.save(updated); err != nil {
		return nil, err
	}
	return object{"deploymentId": next.DeploymentID}, nil
}

func (p *publisher) summary(ctx context.Context) (object, error) {
	instance, err := p.call(ctx, "host.instance.query", "service", object{})
	if err != nil {
		return nil, err
	}
	sample := object{"serverId": instance["serverId"], "serverName": instance["serviceName"], "agentStatus": "online", "sampleStatus": "unknown"}
	// 只读取当前容器的 cgroup 与网络命名空间。宿主机指标和缺失读数不作推断。
	read := func(file string) string {
		data, _ := os.ReadFile(file)
		return strings.TrimSpace(string(data))
	}
	used, e1 := strconv.ParseUint(read("/sys/fs/cgroup/memory.current"), 10, 64)
	limit, e2 := strconv.ParseUint(read("/sys/fs/cgroup/memory.max"), 10, 64)
	if e1 == nil && e2 == nil && limit > 0 && used <= limit {
		sample["memoryPercent"] = float64(used) / float64(limit) * 100
		sample["sampleStatus"] = "fresh"
	}
	if rx, tx, ok := networkTotals(read("/proc/net/dev")); ok {
		sample["networkReceivedBytes"], sample["networkSentBytes"] = rx, tx
		sample["sampleStatus"] = "fresh"
	}
	return object{
		"status":    "ready",
		"metric":    object{"label": "登记次数", "value": strconv.Itoa(len(p.Releases))},
		"target":    object{"kind": "instance", "instanceId": instance["instanceId"]},
		"resources": []object{sample},
	}, nil
}

func networkTotals(text string) (received, sent uint64, ok bool) {
	for _, line := range strings.Split(text, "\n") {
		name, counters, found := strings.Cut(line, ":")
		if !found || strings.TrimSpace(name) == "lo" {
			continue
		}
		fields := strings.Fields(counters)
		if len(fields) < 16 {
			return 0, 0, false
		}
		rx, e1 := strconv.ParseUint(fields[0], 10, 64)
		tx, e2 := strconv.ParseUint(fields[8], 10, 64)
		if e1 != nil || e2 != nil {
			return 0, 0, false
		}
		received, sent, ok = received+rx, sent+tx, true
	}
	return
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	p, err := load(os.Getenv("IQUOPS_PLUGIN_DATA"))
	if err != nil {
		log.Fatal(err)
	}
	server := pluginsdk.Server{ID: "example-publisher", Version: "1.0.0", Handler: p}
	if err := server.Serve(ctx, os.Getenv("IQUOPS_PLUGIN_SOCKET")); err != nil {
		log.Fatal(err)
	}
}
