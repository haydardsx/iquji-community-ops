package application

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/ssh"
)

func (e *BuiltinPluginExecutor) prepareBuiltinImage(ctx context.Context, client *ssh.Client, in PluginExecutionInput) (string, error) {
	arch, err := remoteOutput(ctx, client, "uname -m")
	if err != nil {
		return "", errors.New("PLUGIN_ARCHITECTURE_UNAVAILABLE")
	}
	switch strings.TrimSpace(arch) {
	case "x86_64", "amd64":
		arch = "amd64"
	case "aarch64", "arm64":
		arch = "arm64"
	default:
		return "", errors.New("PLUGIN_ARCHITECTURE_UNSUPPORTED")
	}
	name := "iquops-cert-plugin"
	if in.Manifest.ID == "iquops-tinyslb" {
		name = "iquops-tinyslb"
	}
	if in.Manifest.ID == "iquops-plugin-host" {
		name = "iquops-plugin-host"
	}
	if in.Manifest.ID == "iquops-health" {
		name = "iquops-health-plugin"
	}
	file := name + "-linux-" + arch
	var binary []byte
	candidates := []string{filepath.Join(e.Config.RepositoryRoot, "runtime", file), filepath.Join(e.Config.RepositoryRoot, "desktop", "runtime", file)}
	if executable, er := os.Executable(); er == nil {
		candidates = append(candidates, filepath.Join(filepath.Dir(executable), file))
	}
	for _, candidate := range candidates {
		if binary, err = os.ReadFile(candidate); err == nil {
			break
		}
	}
	if len(binary) == 0 {
		return "", errors.New("PLUGIN_BUNDLED_BINARY_NOT_FOUND")
	}
	digest := sha256.Sum256(binary)
	identity := hex.EncodeToString(digest[:])
	image := "iquops-builtin-" + name + ":" + identity
	if remoteRun(ctx, client, "docker image inspect "+shellQuote(image)+" >/dev/null") == nil {
		return image, nil
	}
	if err = remoteRun(ctx, client, "command -v gzip >/dev/null && command -v sha256sum >/dev/null"); err != nil {
		return "", errors.New("PLUGIN_UPLOAD_TOOL_UNAVAILABLE")
	}
	root := pluginRemoteRoot(in.Instance) + "/build-" + identity
	if err = remoteRun(ctx, client, "install -d -m 0700 "+shellQuote(root)); err != nil {
		return "", errors.New("PLUGIN_IMAGE_BUILD_FAILED")
	}
	compressed, err := compressPluginBinary(binary)
	if err != nil {
		return "", errors.New("PLUGIN_BINARY_COMPRESSION_FAILED")
	}
	if err = writeRemoteStream(ctx, client, pluginBinaryUploadCommand(root+"/plugin", identity), bytes.NewReader(compressed)); err != nil {
		return "", errors.New("PLUGIN_BINARY_UPLOAD_FAILED")
	}
	// 仅复制公开系统 CA；镜像为随包二进制构建，不依赖浮动基础镜像。
	command := "set -e\nfor ca in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt; do if test -s \"$ca\"; then cp \"$ca\" " + shellQuote(root+"/ca-certificates.crt") + "; break; fi; done\ntest -s " + shellQuote(root+"/ca-certificates.crt") + "\nchmod 755 " + shellQuote(root+"/plugin") + "\nchmod 644 " + shellQuote(root+"/ca-certificates.crt") + "\nprintf '%s  %s\\n' " + shellQuote(identity) + " " + shellQuote(root+"/plugin") + " | sha256sum -c - >/dev/null"
	if err = remoteRun(ctx, client, command); err != nil {
		return "", errors.New("PLUGIN_BINARY_VERIFICATION_FAILED")
	}
	dockerfile := "FROM scratch\nCOPY plugin /plugin\nCOPY ca-certificates.crt /etc/ssl/certs/ca-certificates.crt\nENTRYPOINT [\"/plugin\"]\n"
	if err = writeRemoteFile(ctx, client, root+"/Dockerfile", dockerfile); err != nil {
		return "", errors.New("PLUGIN_IMAGE_BUILD_FAILED")
	}
	if err = remoteRun(ctx, client, "docker build --network=none --tag "+shellQuote(image)+" "+shellQuote(root)); err != nil {
		return "", errors.New("PLUGIN_IMAGE_BUILD_FAILED")
	}
	return image, nil
}

func compressPluginBinary(binary []byte) ([]byte, error) {
	var buffer bytes.Buffer
	writer := gzip.NewWriter(&buffer)
	if _, err := writer.Write(binary); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

// 只在完整解压且原始随包二进制摘要一致后替换，失败保留旧文件并清理临时材料。
func pluginBinaryUploadCommand(target, identity string) string {
	temporary := target + ".upload"
	cleanup := "rm -f -- " + shellQuote(temporary)
	return "set -eu\numask 077\ntrap " + shellQuote(cleanup) + " EXIT HUP INT TERM\n" +
		"gzip -dc > " + shellQuote(temporary) + "\n" +
		"printf '%s  %s\\n' " + shellQuote(identity) + " " + shellQuote(temporary) + " | sha256sum -c - >/dev/null\n" +
		"chmod 755 " + shellQuote(temporary) + "\nmv -f -- " + shellQuote(temporary) + " " + shellQuote(target)
}
