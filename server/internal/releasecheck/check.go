// Package releasecheck 只读取官方公开发行信息，不发送工作区数据或认证信息。
package releasecheck

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const latestURL = "https://api.github.com/repos/haydardsx/iquji-community-ops/releases/latest"
const releasesURL = "https://github.com/haydardsx/iquji-community-ops/releases/tag/"

var versionPattern = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$`)

type Result struct {
	CurrentVersion  string `json:"currentVersion"`
	LatestVersion   string `json:"latestVersion"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ReleaseURL      string `json:"releaseUrl"`
}

type version struct {
	numbers    [3]uint64
	prerelease bool
}

func parseVersion(raw string) (version, bool) {
	parts := versionPattern.FindStringSubmatch(raw)
	var result version
	if parts == nil {
		return result, false
	}
	for i := range result.numbers {
		n, err := strconv.ParseUint(parts[i+1], 10, 64)
		if err != nil {
			return result, false
		}
		result.numbers[i] = n
	}
	result.prerelease = parts[4] != ""
	return result, true
}

// Check 仅检查稳定版；下载与安装由用户在浏览器中完成。
func Check(ctx context.Context, current string) (Result, error) {
	return check(ctx, &http.Client{
		Timeout:       15 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}, current)
}

func check(ctx context.Context, client *http.Client, current string) (Result, error) {
	result := Result{CurrentVersion: current}
	installed, ok := parseVersion(current)
	if !ok {
		return result, errors.New("RELEASE_VERSION_INVALID")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, latestURL, nil)
	if err != nil {
		return result, errors.New("RELEASE_CHECK_UNAVAILABLE")
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "iQuji-Ops-Update-Check")
	response, err := client.Do(req)
	if err != nil {
		return result, errors.New("RELEASE_CHECK_UNAVAILABLE")
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusForbidden || response.StatusCode == http.StatusTooManyRequests {
		return result, errors.New("RELEASE_CHECK_RATE_LIMITED")
	}
	if response.StatusCode != http.StatusOK {
		return result, errors.New("RELEASE_CHECK_UNAVAILABLE")
	}
	var release struct {
		Tag        string `json:"tag_name"`
		Draft      bool   `json:"draft"`
		Prerelease bool   `json:"prerelease"`
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, (1<<20)+1))
	if err != nil || len(body) > 1<<20 || json.Unmarshal(body, &release) != nil {
		return result, errors.New("RELEASE_RESPONSE_INVALID")
	}
	latest, ok := parseVersion(release.Tag)
	if !ok || latest.prerelease || release.Draft || release.Prerelease || strings.Contains(release.Tag, "+") {
		return result, errors.New("RELEASE_RESPONSE_INVALID")
	}
	result.LatestVersion = strings.TrimPrefix(release.Tag, "v")
	// 跳转地址由受限版本号生成，不接受远端返回的任意 URL。
	result.ReleaseURL = releasesURL + release.Tag
	for i, n := range latest.numbers {
		if n != installed.numbers[i] {
			result.UpdateAvailable = n > installed.numbers[i]
			return result, nil
		}
	}
	result.UpdateAvailable = installed.prerelease
	return result, nil
}
