package application

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestCompressedPluginUploadVerifiesOriginalBytesBeforeReplacement(t *testing.T) {
	if _, err := exec.LookPath("gzip"); err != nil {
		t.Skip("本机未安装 gzip")
	}
	binary := bytes.Repeat([]byte("插件二进制样本\x00\x01"), 4096)
	compressed, err := compressPluginBinary(binary)
	if err != nil || len(compressed) >= len(binary) {
		t.Fatal("压缩未减少传输或失败", err)
	}
	digest := sha256.Sum256(binary)
	for _, test := range []struct {
		name     string
		input    []byte
		identity string
		valid    bool
	}{
		{"完整流", compressed, hex.EncodeToString(digest[:]), true},
		{"截断流", compressed[:len(compressed)/2], hex.EncodeToString(digest[:]), false},
		{"原二进制摘要不符", compressed, "0000000000000000000000000000000000000000000000000000000000000000", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(dir, "plugin")
			original := []byte("previous-verified-binary")
			if err := os.WriteFile(target, original, 0600); err != nil {
				t.Fatal(err)
			}
			if _, err := exec.LookPath("sha256sum"); err != nil {
				shasum, err := exec.LookPath("shasum")
				if err != nil {
					t.Skip("本机未安装 SHA-256 校验工具")
				}
				if err := os.WriteFile(filepath.Join(dir, "sha256sum"), []byte("#!/bin/sh\nexec "+shellQuote(shasum)+" -a 256 \"$@\"\n"), 0700); err != nil {
					t.Fatal(err)
				}
			}
			command := exec.Command("sh", "-c", pluginBinaryUploadCommand(target, test.identity))
			command.Env = append(os.Environ(), "PATH="+dir+string(os.PathListSeparator)+os.Getenv("PATH"))
			command.Stdin = bytes.NewReader(test.input)
			err := command.Run()
			if (err == nil) != test.valid {
				t.Fatal("传输校验结果错误", err)
			}
			actual, err := os.ReadFile(target)
			if err != nil {
				t.Fatal(err)
			}
			want := original
			if test.valid {
				want = binary
			}
			if !bytes.Equal(actual, want) {
				t.Fatal("未完整核验即覆盖了目标二进制")
			}
			if _, err := os.Stat(target + ".upload"); !os.IsNotExist(err) {
				t.Fatal("上传结束留下未验证的临时文件", err)
			}
		})
	}
}
