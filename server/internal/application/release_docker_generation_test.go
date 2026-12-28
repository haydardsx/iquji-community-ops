package application

import (
	"context"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDockerGenerationKeepsContainerIdentityAndExistingGeneration(t *testing.T) {
	config := domain.Object{"runtimeKind": "docker", "releaseStrategy": "continuous", "readiness": domain.Object{"path": "/ready", "statusCodes": []int{204}}, "services": []domain.Object{{"slotKey": "web", "serviceName": "web", "serverId": "server_a"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "http", "protocol": "http", "targetPort": 8080}}}}
	plan := domain.Object{"id": "rel_new", "applicationId": "app_a", "buildSnapshot": cloneDeploymentDeclaration(config)}
	app := domain.Object{"id": "app_a", "deploymentGenerations": domain.Object{"current": domain.Object{"id": "rel_old", "services": objectSlice(config["services"])}}}
	prepareGenerationPlan(domain.State{Applications: []domain.Object{app}}, plan, config)
	gen := objectMapFromAny(plan["generation"])
	old := objectSlice(gen["previousServices"])[0]
	candidate := objectSlice(gen["services"])[0]
	if dockerApplicationContainerName("app_a", old) != "iquops-app_a-web" || dockerApplicationContainerName("app_a", candidate) != "iquops-app_a-web-g-rel_new" {
		t.Fatal("单机双代应使用不同的容器物理名称")
	}
	if objectSlice(config["services"])[0]["dockerGeneration"] != nil {
		t.Fatal("发布计划改写了逻辑草稿")
	}
	app["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "rel_new", "services": gen["services"]}, "previous": domain.Object{"id": "rel_old", "services": gen["previousServices"]}}
	inactive := inactiveDockerContainers(app)
	if !inactive["iquops-app_a-web"] || inactive["iquops-app_a-web-g-rel_new"] {
		t.Fatal("运行态未正确隔离旧代")
	}
}

func TestDockerServiceHTTPProbeUsesBridgeAndAllowedStatusCodes(t *testing.T) {
	config := domain.Object{"ports": []domain.Object{{"targetPort": 8080, "protocol": "http"}, {"targetPort": 22, "protocol": "tcp"}}, "readiness": domain.Object{"path": "/ready?q=a'b", "statusCodes": []int{204}}}
	for _, code := range []string{"204", "503"} {
		client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
			if !strings.Contains(command, "iquops-app-app_a") || !strings.Contains(command, "nsenter") || strings.Contains(command, "swarm") || strings.Contains(command, "docker service") || strings.Contains(command, ":22") || !strings.Contains(command, shellQuote("/ready?q=a'b")) {
				t.Error("单机 HTTP 核验探测了错误的运行资源")
			}
			return code, 0
		})
		err := verifyHTTPReplicas(context.Background(), containerPeer{client: client}, "container123", "iquops-app-app_a", 1, true, config)
		if (err == nil) != (code == "204") {
			t.Fatal("未按服务健康检查的状态码判定", code, err)
		}
	}
}
