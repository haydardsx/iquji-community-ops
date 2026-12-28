package application

import (
	"strings"
	"testing"
)

func TestRuntimeResourceExecutorScriptsUseStableImagesAndDestructiveUninstall(t *testing.T) {
	traefikScript := traefikInstallScript(TraefikRuntimeExecutionInput{
		Service: "iquops-traefik",
		Image:   "traefik:v3.7",
		ImagePullCandidates: []string{
			"traefik:v3.7",
			"public.ecr.aws/docker/library/traefik:v3.7",
			"ghcr.io/traefik/traefik:3.7",
		},
		Network:   "iquops-public",
		HTTPPort:  80,
		HTTPSPort: 443,
	})
	for _, expected := range []string{
		"docker network inspect 'iquops-gateway'",
		"docker network create --driver bridge --label iquops.owner=iquops 'iquops-gateway'",
		"TRAEFIK_NETWORK_INVALID",
		"docker container run -d --name 'iquops-traefik'",
		"--publish '80:80/tcp'",
		"--publish '443:443/tcp'",
		"docker image inspect 'traefik:v3.7'",
		"for candidate in 'traefik:v3.7' 'public.ecr.aws/docker/library/traefik:v3.7' 'ghcr.io/traefik/traefik:3.7'; do",
		"timeout 90 docker pull \"$candidate\"",
		"docker tag \"$resolved_image\" 'traefik:v3.7'",
		"traefik:v3.7",
		"--providers.file.watch=true",
		"/opt/iquops/traefik",
	} {
		if !strings.Contains(traefikScript, expected) {
			t.Fatalf("Traefik install script missing %q", expected)
		}
	}
	if strings.Contains(traefikScript, "traefik:v3.3") {
		t.Fatal("Traefik install script uses an outdated image")
	}
	for _, unsafe := range []string{"docker service", "docker.sock", "providers.swarm", "certificatesresolvers."} {
		if strings.Contains(traefikScript, unsafe) {
			t.Fatalf("独立网关错误依赖 %s", unsafe)
		}
	}
}
