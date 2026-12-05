package plugins

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

const MaxPackageBytes = 16 << 20

type Package struct {
	Manifest Manifest
	Digest   string
	Files    map[string][]byte
}

func ReadPackage(input io.Reader) (Package, error) {
	result := Package{Files: map[string][]byte{}}
	data, err := io.ReadAll(io.LimitReader(input, MaxPackageBytes+1))
	if err != nil {
		return result, err
	}
	if len(data) > MaxPackageBytes {
		return result, errors.New("PLUGIN_PACKAGE_TOO_LARGE")
	}
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return result, errors.New("PLUGIN_PACKAGE_INVALID")
	}
	if len(archive.File) > 128 {
		return result, errors.New("PLUGIN_PACKAGE_TOO_MANY_FILES")
	}
	total := 0
	for _, file := range archive.File {
		name := file.Name
		if file.FileInfo().IsDir() {
			continue
		}
		if name != path.Clean(name) || strings.Contains(name, "\\") || strings.HasPrefix(name, "/") || strings.HasPrefix(name, "../") || file.Mode()&os.ModeSymlink != 0 {
			return result, errors.New("PLUGIN_PACKAGE_PATH_INVALID")
		}
		if name != "manifest.json" && name != "ui/index.html" {
			return result, errors.New("PLUGIN_PACKAGE_FILE_UNSUPPORTED")
		}
		if _, exists := result.Files[name]; exists {
			return result, errors.New("PLUGIN_PACKAGE_DUPLICATE_FILE")
		}
		reader, e := file.Open()
		if e != nil {
			return result, e
		}
		content, e := io.ReadAll(io.LimitReader(reader, MaxPackageBytes-int64(total)+1))
		_ = reader.Close()
		if e != nil {
			return result, e
		}
		total += len(content)
		if total > MaxPackageBytes {
			return result, errors.New("PLUGIN_PACKAGE_TOO_LARGE")
		}
		result.Files[name] = content
	}
	result.Manifest, err = DecodeManifest(result.Files["manifest.json"], false)
	if err != nil {
		return result, err
	}
	if result.Manifest.Frontend != "" && len(result.Files[result.Manifest.Frontend]) == 0 {
		return result, errors.New("PLUGIN_FRONTEND_MISSING")
	}
	hash := sha256.Sum256(data)
	result.Digest = hex.EncodeToString(hash[:])
	return result, nil
}

// StorePackage 只写入按摘要命名的不可变目录；归档内容不能选择目标路径。
func StorePackage(root string, pkg Package) error {
	if !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(pkg.Digest) {
		return errors.New("PLUGIN_PACKAGE_DIGEST_INVALID")
	}
	if err := os.MkdirAll(root, 0700); err != nil {
		return err
	}
	target := filepath.Join(root, pkg.Digest)
	if _, err := os.Stat(target); err == nil {
		return nil
	}
	stage, err := os.MkdirTemp(root, ".stage-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	for name, data := range pkg.Files {
		if name != "manifest.json" && name != "ui/index.html" {
			return errors.New("PLUGIN_PACKAGE_PATH_INVALID")
		}
		file := filepath.Join(stage, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(file, data, 0600); err != nil {
			return err
		}
	}
	return os.Rename(stage, target)
}
