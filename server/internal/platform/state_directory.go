package platform

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const migrationSource = ".migrated-from"

func StateDirectory() (string, error) {
	if override := strings.TrimSpace(os.Getenv("IQUOPS_STATE_DIR")); override != "" {
		return filepath.Abs(override)
	}
	return userStateDirectory()
}

func userStateDirectory() (string, error) {
	dir, err := os.UserHomeDir()
	if err != nil || !filepath.IsAbs(dir) {
		return "", errors.New("无法确定用户目录")
	}
	return filepath.Join(dir, ".iquji-ops"), nil
}

func legacyDesktopDirectory() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "IQuOps", "state")
}

// 旧客户端配置固定了迁移前的绝对目录。仅映射确实导入过的旧目录。
func MCPStateDirectory() (string, error) {
	dir, err := StateDirectory()
	if err != nil || os.Getenv("IQUOPS_STATE_DIR") == "" {
		return dir, err
	}
	current, err := userStateDirectory()
	if err == nil {
		source, err := os.ReadFile(filepath.Join(current, migrationSource))
		if err == nil && string(source) == dir {
			return current, nil
		}
	}
	return dir, nil
}

func PrepareStateDirectory(ctx context.Context, root string) error {
	target, err := StateDirectory()
	if err != nil {
		return err
	}
	if strings.TrimSpace(os.Getenv("IQUOPS_STATE_DIR")) != "" {
		return ensureStateDirectory(target)
	}
	legacy := []string{legacyDesktopDirectory()}
	if filepath.IsAbs(root) {
		legacy = append(legacy, filepath.Join(root, ".local", "state", "iquops"))
	}
	return prepareUserDirectory(ctx, target, legacy)
}

func ensureStateDirectory(path string) error {
	if err := os.MkdirAll(path, 0700); err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("状态目录不是独立目录：%s", path)
	}
	return nil
}

func validStateDestination(target string) (bool, error) {
	info, err := os.Lstat(target)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.IsDir() {
		return false, fmt.Errorf("状态目录不是独立目录：%s", target)
	}
	for _, name := range []string{"state.sqlite", migrationSource} {
		file, err := os.Lstat(filepath.Join(target, name))
		if err == nil && file.Mode().IsRegular() {
			return true, nil
		}
		if err == nil || !errors.Is(err, os.ErrNotExist) {
			return false, fmt.Errorf("状态文件不可用：%s", name)
		}
	}
	return false, nil
}

// 两处独立数据需要由使用者选定本次运行目录。
type StateDirectoryConflict struct {
	Directories []string
}

func (c *StateDirectoryConflict) Error() string {
	return "发现多份本机数据，请用 IQUOPS_STATE_DIR 选择要使用的目录：" + strings.Join(c.Directories, "、")
}

func prepareUserDirectory(ctx context.Context, target string, candidates []string) error {
	ready, err := validStateDestination(target)
	if err != nil {
		return err
	}
	var migrated string
	if ready {
		record, err := os.ReadFile(filepath.Join(target, migrationSource))
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		migrated = string(record)
	}
	var sources []string
	seen := map[string]bool{target: true, "": true}
	for _, candidate := range candidates {
		if seen[candidate] || candidate == migrated {
			continue
		}
		seen[candidate] = true
		entries, err := os.ReadDir(candidate)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		for _, entry := range entries {
			switch entry.Name() {
			case "worker.lock", ".migration.lock", "automation.port":
				if ready {
					continue
				}
			}
			info, err := os.Lstat(candidate)
			if err != nil || !info.IsDir() {
				return fmt.Errorf("旧状态目录不可用：%s", candidate)
			}
			sources = append(sources, candidate)
			break
		}
	}
	if len(sources) == 0 {
		return ensureStateDirectory(target)
	}
	if ready {
		return &StateDirectoryConflict{Directories: append([]string{target}, sources...)}
	}
	if len(sources) > 1 {
		return &StateDirectoryConflict{Directories: sources}
	}
	source := sources[0]

	// 串行化 API 与 Worker 的首次启动。旧 Worker 的锁单独检查，避免复制运行中的附件和授权。
	mutex, err := os.OpenFile(filepath.Join(source, ".migration.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer mutex.Close()
	deadline := time.NewTimer(30 * time.Second)
	defer deadline.Stop()
	for {
		unlock, lockErr := tryWorkerFileLock(mutex)
		if lockErr == nil {
			defer unlock()
			break
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return fmt.Errorf("未能获得本机数据迁移锁：%w", lockErr)
		case <-time.After(100 * time.Millisecond):
		}
	}
	if ready, err := validStateDestination(target); ready || err != nil {
		if err != nil {
			return err
		}
		record, err := os.ReadFile(filepath.Join(target, migrationSource))
		if err == nil && string(record) == source {
			return nil
		}
		return &StateDirectoryConflict{Directories: []string{target, source}}
	}
	releaseWorker, err := AcquireWorkerLock(source)
	if err != nil {
		return fmt.Errorf("请退出使用旧数据目录的 Ops 后重试：%w", err)
	}
	defer releaseWorker()

	stage, err := os.MkdirTemp(filepath.Dir(target), ".iquji-ops-migration-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err = copyLegacyState(ctx, source, stage); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(stage, migrationSource), []byte(source), 0600); err != nil {
		return err
	}
	if _, err = os.Lstat(target); err == nil {
		// 只允许移除空的预建目录；保留其中现存的任何文件供用户核对。
		if err = os.Remove(target); err != nil {
			return fmt.Errorf("目标目录包含已有数据：%w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return os.Rename(stage, target)
}

func copyLegacyState(ctx context.Context, source, stage string) error {
	return filepath.WalkDir(source, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name, err := filepath.Rel(source, path)
		if err != nil || name == "." {
			return err
		}
		switch name {
		case "worker.lock", ".migration.lock", "automation.port", "state.sqlite-shm", "state.sqlite-wal", "state.sqlite-journal":
			return nil
		}
		dest := filepath.Join(stage, name)
		if entry.IsDir() {
			return os.Mkdir(dest, 0700)
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("旧状态中含有非常规文件：%s", name)
		}
		if name == "state.sqlite" {
			return snapshotState(ctx, path, dest)
		}
		src, err := os.Open(path)
		if err != nil {
			return err
		}
		defer src.Close()
		file, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		_, copyErr := io.Copy(file, src)
		return errors.Join(copyErr, file.Sync(), file.Close())
	})
}

func snapshotState(ctx context.Context, source, dest string) error {
	path := filepath.ToSlash(source)
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	uri := url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return err
	}
	defer db.Close()
	// VACUUM INTO 从一致的读事务复制已提交的 WAL，保留原库供回退。
	if _, err = db.ExecContext(ctx, "VACUUM INTO ?", dest); err != nil {
		return err
	}
	if err = os.Chmod(dest, 0600); err != nil {
		return err
	}
	copied, err := sql.Open("sqlite", dest)
	if err != nil {
		return err
	}
	defer copied.Close()
	var check string
	if err = copied.QueryRowContext(ctx, "PRAGMA quick_check").Scan(&check); err != nil {
		return err
	}
	if check != "ok" {
		return errors.New("迁移后的数据库完整性检查失败")
	}
	return nil
}
