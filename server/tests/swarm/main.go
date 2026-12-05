package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func main() {
	if os.Getenv("BACKEND") != "" {
		backend()
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Minute)
	defer cancel()
	driver := &gateway.TraefikDriver{DynamicDir: "/data", CertificateDir: "/data/certs", ChallengeURL: "http://" + os.Getenv("OLD_SERVICE") + ":8080", HTTPAddress: os.Getenv("GATEWAY_SERVICE") + ":80", HTTPSAddress: os.Getenv("GATEWAY_SERVICE") + ":443"}
	faults := &failureDriver{TraefikDriver: driver}
	var engine *gateway.TinySLB
	var err error
	for ctx.Err() == nil {
		engine, err = gateway.Open(ctx, "/state", faults)
		if err == nil {
			break
		}
		time.Sleep(time.Second)
	}
	if err != nil {
		log.Fatal(err)
	}
	route := func(rev, host string) gateway.RouteSpec {
		return gateway.RouteSpec{ID: "route-test", ApplicationID: "app-test", Revision: rev, Domains: []gateway.Domain{{Name: "acceptance.invalid"}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}}, Targets: []gateway.BackendTarget{{ID: rev, SlotKey: "web", Generation: rev, Address: host, Port: 8080, Weight: 1, State: "active", Health: gateway.HealthPolicy{Path: "/ready", StatusCodes: []int{200}}}}}
	}
	// 测试源从真实Swarm task地址读取，禁止使用VIP替代。
	old := os.Getenv("OLD_IP")
	next := os.Getenv("NEW_IP")
	if old == "" || next == "" {
		log.Fatal("task IP required")
	}
	if _, err = engine.SyncRoutes(ctx, gateway.RouteBatch{ApplicationID: "app-test", Revision: "g1", Routes: []gateway.RouteSpec{route("g1", old)}}); err != nil {
		log.Fatal(err)
	}
	healthCtx, stopHealth := context.WithCancel(ctx)
	healthDone := make(chan struct{})
	go func() { defer close(healthDone); engine.Run(healthCtx) }()
	request := func(path string) (string, error) {
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://"+os.Getenv("GATEWAY_SERVICE")+path, nil)
		req.Host = "acceptance.invalid"
		res, e := http.DefaultClient.Do(req)
		if e != nil {
			return "", e
		}
		defer res.Body.Close()
		b, e := io.ReadAll(res.Body)
		if res.StatusCode != 200 {
			return "", fmt.Errorf("status %d", res.StatusCode)
		}
		return string(b), e
	}
	ws, _, err := websocket.Dial(ctx, "ws://"+os.Getenv("GATEWAY_SERVICE")+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Host": []string{"acceptance.invalid"}}, Host: "acceptance.invalid"})
	if err != nil {
		log.Fatal(err)
	}
	defer ws.CloseNow()
	if err = ws.Write(ctx, websocket.MessageText, []byte("before")); err != nil {
		log.Fatal(err)
	}
	_, data, err := ws.Read(ctx)
	if err != nil || string(data) != "old:before" {
		log.Fatalf("websocket initial %s %v", data, err)
	}
	slow := make(chan string, 1)
	go func() { v, e := request("/slow"); slow <- fmt.Sprint(v, "|", e) }()
	var failures, requests atomic.Int64
	pollCtx, stopPoll := context.WithCancel(ctx)
	go func() {
		for pollCtx.Err() == nil {
			_, e := request("/")
			requests.Add(1)
			if e != nil {
				failures.Add(1)
			}
			time.Sleep(40 * time.Millisecond)
		}
	}()
	time.Sleep(time.Second)
	if _, err = engine.SyncRoutes(ctx, gateway.RouteBatch{ApplicationID: "app-test", Revision: "g2", ExpectedRevision: "g1", Routes: []gateway.RouteSpec{route("g2", next)}}); err != nil {
		log.Fatal(err)
	}
	got, err := request("/")
	if err != nil || got != "new" {
		log.Fatalf("new request %s %v", got, err)
	}
	if err = ws.Write(ctx, websocket.MessageText, []byte("after")); err != nil {
		log.Fatal(err)
	}
	_, data, err = ws.Read(ctx)
	if err != nil || string(data) != "old:after" {
		log.Fatalf("old websocket interrupted %s %v", data, err)
	}
	if got = <-slow; got != "old|<nil>" {
		log.Fatalf("old slow request interrupted %s", got)
	}
	bad := route("g3", next)
	bad.Targets[0].Port = 1
	badCtx, badCancel := context.WithTimeout(ctx, 2*time.Second)
	_, err = engine.SyncRoutes(badCtx, gateway.RouteBatch{ApplicationID: "app-test", Revision: "g3", ExpectedRevision: "g2", Routes: []gateway.RouteSpec{bad}})
	badCancel()
	if err == nil {
		log.Fatal("unready candidate accepted")
	}
	status, _ := engine.Status(ctx)
	if status.Applications["app-test"].Revision != "g2" {
		log.Fatal("unready revision applied")
	}
	faults.failNext.Store(true)
	if _, err = engine.SyncRoutes(ctx, gateway.RouteBatch{ApplicationID: "app-test", Revision: "g-failed", ExpectedRevision: "g2", Routes: []gateway.RouteSpec{route("g-failed", old)}}); err == nil {
		log.Fatal("injected cutover failure accepted")
	}
	status, _ = engine.Status(ctx)
	got, err = request("/")
	if err != nil || got != "new" || status.Applications["app-test"].Revision != "g2" {
		log.Fatal("failed cutover did not restore previous revision")
	}
	got, err = request("/.well-known/acme-challenge/token?value=1")
	if err != nil || got != "challenge:/.well-known/acme-challenge/token?value=1" {
		log.Fatalf("challenge priority %s %v", got, err)
	}
	stopPoll()
	time.Sleep(100 * time.Millisecond)
	if failures.Load() != 0 {
		log.Fatalf("request failures %d", failures.Load())
	}
	if err = verifyHealthFailures(ctx); err != nil {
		log.Fatal(err)
	}
	if err = verifyCertificates(ctx, driver); err != nil {
		log.Fatal(err)
	}
	stopHealth()
	<-healthDone
	if err = engine.Close(); err != nil {
		log.Fatal(err)
	}
	reopened, err := gateway.Open(ctx, "/state", driver)
	if err != nil {
		log.Fatal(err)
	}
	defer reopened.Close()
	status, err = reopened.Status(ctx)
	if err != nil || status.Applications["app-test"].Revision != "g2" {
		log.Fatal("重启未恢复最后有效修订")
	}
	if err = verifyScaling(ctx, reopened); err != nil {
		log.Fatal(err)
	}
	b, _ := json.Marshal(map[string]any{"passed": true, "httpRequests": requests.Load(), "failures": failures.Load(), "slowRequestPreserved": true, "websocketPreserved": true, "unreadyRejected": true, "challengePreserved": true, "certificateRotationVerified": true, "restartRecovered": true, "failedCutoverRestored": true, "healthRemovalRecovered": true, "challengeFailureClosed": true, "scaleUpReadinessVerified": true, "slotWeightPreserved": true, "generationShrinkOldRetained": true, "scalingWebsocketPreserved": true})
	fmt.Println(string(b))
}
func backend() {
	label := os.Getenv("BACKEND")
	var unready, challengeOff atomic.Bool
	readyAt := time.Now()
	if os.Getenv("SWARM_SLOT") == "2" {
		// 扩容新增副本延迟就绪，确保验收实际观察到暂不接流。
		readyAt = readyAt.Add(20 * time.Second)
	}
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/__test/") {
			switch strings.TrimPrefix(r.URL.Path, "/__test/") {
			case "ready":
				unready.Store(false)
			case "unready":
				unready.Store(true)
			case "challenge-on":
				challengeOff.Store(false)
			case "challenge-off":
				challengeOff.Store(true)
			default:
				http.NotFound(w, r)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Path == "/ready" && (unready.Load() || time.Now().Before(readyAt)) {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/.well-known/acme-challenge/") {
			if challengeOff.Load() {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			fmt.Fprint(w, "challenge:"+r.URL.RequestURI())
			return
		}
		if r.URL.Path == "/ws" {
			c, e := websocket.Accept(w, r, nil)
			if e != nil {
				return
			}
			defer c.CloseNow()
			for {
				typ, msg, e := c.Read(r.Context())
				if e != nil {
					return
				}
				if c.Write(r.Context(), typ, []byte(label+":"+string(msg))) != nil {
					return
				}
			}
		}
		if r.URL.Path == "/slow" {
			time.Sleep(15 * time.Second)
		}
		fmt.Fprint(w, label)
	})
	log.Fatal(http.ListenAndServe(":8080", nil))
}
