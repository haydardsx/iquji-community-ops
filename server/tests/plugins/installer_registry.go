package main

import (
	"archive/tar"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

type fixtureImage struct {
	manifest []byte
	digest   string
	blobs    map[string][]byte
}

func imageDigest(data []byte) string {
	sum := sha256.Sum256(data)
	return "sha256:" + hex.EncodeToString(sum[:])
}
func readFixtureImage(file string) (fixtureImage, error) {
	image := fixtureImage{blobs: map[string][]byte{}}
	archive, err := os.Open(file)
	if err != nil {
		return image, err
	}
	defer archive.Close()
	files := map[string][]byte{}
	reader := tar.NewReader(archive)
	for {
		header, e := reader.Next()
		if e == io.EOF {
			break
		}
		if e != nil {
			return image, e
		}
		if header.Typeflag != tar.TypeReg {
			continue
		}
		data, e := io.ReadAll(io.LimitReader(reader, 128<<20))
		if e != nil {
			return image, e
		}
		files[header.Name] = data
	}
	var manifests []struct {
		Config string
		Layers []string
	}
	if err = json.Unmarshal(files["manifest.json"], &manifests); err != nil || len(manifests) != 1 {
		return image, errors.New("测试镜像归档无效")
	}
	descriptor := func(name, media string) map[string]any {
		data := files[name]
		digest := imageDigest(data)
		image.blobs[digest] = data
		return map[string]any{"mediaType": media, "size": len(data), "digest": digest}
	}
	layers := []map[string]any{}
	for _, layer := range manifests[0].Layers {
		layers = append(layers, descriptor(layer, "application/vnd.docker.image.rootfs.diff.tar"))
	}
	image.manifest, err = json.Marshal(map[string]any{"schemaVersion": 2, "mediaType": "application/vnd.docker.distribution.manifest.v2+json", "config": descriptor(manifests[0].Config, "application/vnd.docker.container.image.v1+json"), "layers": layers})
	image.digest = imageDigest(image.manifest)
	return image, err
}

// 注册表仅在临时 daemon 容器内回环监听，提供同次本地构建且按摘要固定的镜像。
func startFixtureRegistry(ctx context.Context) (map[string]string, error) {
	images := map[string]fixtureImage{}
	refs := map[string]string{}
	for _, version := range []string{"1.0.0", "1.1.0"} {
		image, err := readFixtureImage(filepath.Join("/fixtures", version+".tar"))
		if err != nil {
			return nil, err
		}
		images[image.digest] = image
		refs[version] = "127.0.0.1:5000/example-echo@" + image.digest
	}
	listener, err := net.Listen("tcp", "127.0.0.1:5000")
	if err != nil {
		return nil, err
	}
	server := &http.Server{ReadHeaderTimeout: 0, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "只读测试注册表", 405)
			return
		}
		w.Header().Set("Docker-Distribution-API-Version", "registry/2.0")
		if r.URL.Path == "/v2/" {
			w.WriteHeader(200)
			return
		}
		if suffix, ok := strings.CutPrefix(r.URL.Path, "/v2/example-echo/manifests/"); ok {
			if image, found := images[suffix]; found {
				w.Header().Set("Content-Type", "application/vnd.docker.distribution.manifest.v2+json")
				w.Header().Set("Docker-Content-Digest", image.digest)
				w.Header().Set("Content-Length", fmt.Sprint(len(image.manifest)))
				if r.Method == http.MethodGet {
					w.Write(image.manifest)
				}
				return
			}
		}
		if suffix, ok := strings.CutPrefix(r.URL.Path, "/v2/example-echo/blobs/"); ok {
			for _, image := range images {
				if data, found := image.blobs[suffix]; found {
					w.Header().Set("Content-Type", "application/octet-stream")
					w.Header().Set("Content-Length", fmt.Sprint(len(data)))
					if r.Method == http.MethodGet {
						w.Write(data)
					}
					return
				}
			}
		}
		http.NotFound(w, r)
	})}
	go func() { <-ctx.Done(); server.Close() }()
	go server.Serve(listener)
	return refs, nil
}
