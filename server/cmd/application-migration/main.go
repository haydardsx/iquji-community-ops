// application-migration 在停机副本上核对应用身份。不能通过正常启动入口加载旧状态，
// 因为启动时会自动补齐应用资产并写回。
package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string, out io.Writer) error {
	if len(args) == 0 || len(args) != map[string]int{"preview": 2, "apply": 3, "rollback": 4}[args[0]] {
		return errors.New("用法：application-migration preview OLD.sqlite | apply OLD.sqlite NEW.sqlite | rollback OLD.sqlite NEW.sqlite REVERTED.sqlite")
	}
	original, err := readOriginal(args[1])
	if err != nil {
		return err
	}
	plan := domain.PreviewApplicationMigration(original.state)
	if args[0] == "preview" || len(plan.Conflicts) != 0 {
		if err := json.NewEncoder(out).Encode(map[string]any{"mappings": plan.Mappings, "conflicts": plan.Conflicts}); err != nil {
			return err
		}
		if len(plan.Conflicts) != 0 {
			return errors.New("APPLICATION_MIGRATION_CONFLICT")
		}
		return nil
	}
	return copyWithChange(args[len(args)-2], args[len(args)-1], func(current *snapshot) error {
		if args[0] == "apply" {
			if err := plan.Apply(&current.state); err != nil {
				return err
			}
			for name, records := range map[string][]domain.Object{
				"applications":      current.state.Applications,
				"applicationAssets": current.state.ApplicationAssets,
			} {
				encoded, err := json.Marshal(records)
				if err != nil {
					return err
				}
				current.raw[name] = encoded
			}
			return nil
		}
		// 先在最新副本上检查漂移和引用，再恢复旧记录原有的数组及缺省字段。
		if err := plan.Rollback(&current.state); err != nil {
			return err
		}
		for _, name := range []string{"applications", "applicationAssets"} {
			if old, ok := original.raw[name]; ok {
				current.raw[name] = old
			} else {
				delete(current.raw, name)
			}
		}
		return nil
	})
}

type snapshot struct {
	raw   map[string]json.RawMessage
	state domain.State
}

func load(db *sql.DB) (snapshot, error) {
	var s snapshot
	var raw []byte
	if err := db.QueryRow("SELECT state FROM app_state WHERE id='current'").Scan(&raw); err != nil {
		return s, errors.New("无法读取当前应用状态")
	}
	if err := json.Unmarshal(raw, &s.raw); err != nil || s.raw == nil {
		return s, errors.New("应用状态格式无效")
	}
	// 配置中可能含有超过浮点数精度的标识。只替换应用字段，其他字段保留原始 JSON。
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&s.state); err != nil {
		return s, errors.New("无法解析应用状态")
	}
	return s, nil
}

func readOriginal(name string) (snapshot, error) {
	if _, err := offlineFile(name); err != nil {
		return snapshot{}, err
	}
	db, err := openCopy(name, "mode=ro&immutable=1")
	if err != nil {
		return snapshot{}, err
	}
	defer db.Close()
	return load(db)
}

func openCopy(name, options string) (*sql.DB, error) {
	path, err := filepath.Abs(name)
	if err != nil {
		return nil, err
	}
	path = filepath.ToSlash(path)
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	uri := url.URL{Scheme: "file", Path: path, RawQuery: options}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("PRAGMA trusted_schema = OFF"); err != nil {
		db.Close()
		return nil, err
	}
	var check string
	if err := db.QueryRow("PRAGMA quick_check").Scan(&check); err != nil || check != "ok" {
		db.Close()
		return nil, errors.New("SQLite 完整性检查未通过")
	}
	return db, nil
}

func noSidecars(name string) error {
	for _, suffix := range []string{"-wal", "-shm", "-journal"} {
		if _, err := os.Lstat(name + suffix); !errors.Is(err, os.ErrNotExist) {
			return errors.New("检测到 SQLite 辅助文件或无法确认其状态，请使用停机后取得的完整副本和全新输出路径")
		}
	}
	return nil
}

func offlineFile(name string) (os.FileInfo, error) {
	info, err := os.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("输入必须是 SQLite 普通文件")
	}
	return info, noSidecars(name)
}

// 独立目录隔离临时库及其日志。硬链接仅在目标尚不存在时发布完整副本。
func copyWithChange(source, target string, change func(*snapshot) error) error {
	if err := noSidecars(target); err != nil {
		return err
	}
	before, err := offlineFile(source)
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp(filepath.Dir(target), ".application-migration-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	temp := filepath.Join(dir, "copy.sqlite")
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := os.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	n, copyErr := io.Copy(output, input)
	if err := errors.Join(copyErr, output.Sync(), output.Close()); err != nil {
		return err
	}
	after, err := offlineFile(source)
	if err != nil || n != before.Size() || !os.SameFile(before, after) || after.Size() != n || !before.ModTime().Equal(after.ModTime()) {
		return errors.New("复制过程中输入文件发生变化")
	}
	if err := changeCopy(temp, change); err != nil {
		return err
	}
	if _, err := readOriginal(temp); err != nil {
		return err
	}
	if err := noSidecars(target); err != nil {
		return err
	}
	return os.Link(temp, target)
}

func changeCopy(name string, change func(*snapshot) error) error {
	db, err := openCopy(name, "mode=rw")
	if err != nil {
		return err
	}
	defer db.Close()
	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM sqlite_schema WHERE type='trigger' AND tbl_name='app_state' COLLATE NOCASE").Scan(&count); err != nil || count != 0 {
		return errors.New("无法排除应用状态触发器引入的额外写入")
	}
	current, err := load(db)
	if err != nil {
		return err
	}
	if err := change(&current); err != nil {
		return err
	}
	raw, err := json.Marshal(current.raw)
	if err != nil {
		return err
	}
	result, err := db.Exec("UPDATE app_state SET state=? WHERE id='current'", string(raw))
	if err != nil {
		return err
	}
	if rows, err := result.RowsAffected(); err != nil || rows != 1 {
		return errors.New("当前状态行数异常")
	}
	return db.Close()
}
