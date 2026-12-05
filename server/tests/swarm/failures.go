package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"sync/atomic"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// 故障发生在真实配置生效之后，要求协调器恢复此前修订和入口。
type failureDriver struct {
	*gateway.TraefikDriver
	failNext atomic.Bool
}

func (d *failureDriver) Apply(ctx context.Context, snapshot gateway.Snapshot) error {
	if err := d.TraefikDriver.Apply(ctx, snapshot); err != nil {
		return err
	}
	if d.failNext.Swap(false) {
		return errors.New("INJECTED_APPLY_READBACK_FAILURE")
	}
	return nil
}

func testControl(ctx context.Context, address, action string) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, "http://"+address+":8080/__test/"+action, nil)
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return fmt.Errorf("测试控制失败: %d", response.StatusCode)
	}
	return nil
}

func verifyHealthFailures(ctx context.Context) error {
	status := func(path string) (int, error) {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+os.Getenv("GATEWAY_SERVICE")+path, nil)
		req.Host = "acceptance.invalid"
		response, err := http.DefaultClient.Do(req)
		if err != nil {
			return 0, err
		}
		defer response.Body.Close()
		return response.StatusCode, nil
	}
	if err := testControl(ctx, os.Getenv("OLD_IP"), "challenge-off"); err != nil {
		return err
	}
	code, err := status("/.well-known/acme-challenge/token")
	if err != nil || code != http.StatusServiceUnavailable {
		return fmt.Errorf("challenge故障落入业务路由: %d %v", code, err)
	}
	if err := testControl(ctx, os.Getenv("OLD_IP"), "challenge-on"); err != nil {
		return err
	}
	if err := testControl(ctx, os.Getenv("NEW_IP"), "unready"); err != nil {
		return err
	}
	wait := func(wanted int) error {
		deadline := time.Now().Add(35 * time.Second)
		for time.Now().Before(deadline) && ctx.Err() == nil {
			code, err := status("/")
			if err == nil && code == wanted {
				return nil
			}
			time.Sleep(300 * time.Millisecond)
		}
		return fmt.Errorf("远端健康状态未转为HTTP %d", wanted)
	}
	if err := wait(http.StatusServiceUnavailable); err != nil {
		return err
	}
	if err := testControl(ctx, os.Getenv("NEW_IP"), "ready"); err != nil {
		return err
	}
	return wait(http.StatusOK)
}
