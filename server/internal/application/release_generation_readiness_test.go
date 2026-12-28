package application

import (
	"context"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGenerationHealthChecksEveryReplicaAndPort(t *testing.T) {
	swarm := domain.Object{"releaseStrategy": "continuous", "ports": []domain.Object{{"targetPort": 8080, "protocol": "http"}, {"targetPort": 8081, "protocol": "http"}}, "readiness": domain.Object{"path": "/status?q=a'b", "statusCodes": []int{200, 204}}}
	svc := domain.Object{"replicas": 2}
	for _, tc := range []struct {
		raw string
		ok  bool
	}{
		{"200\n204\n204\n200\n", true}, {"200\n200\n200\n", false}, {"200\n502\n200\n200\n", false}, {"", false},
	} {
		client, _, _ := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
			if !strings.Contains(cmd, shellQuote("/status?q=a'b")) || strings.Count(cmd, "nsenter") != 2 || !strings.Contains(cmd, "com.docker.swarm.service.id=web") {
				t.Error("就绪探测没有限定端口、路径及服务")
			}
			return tc.raw, 0
		})
		if err := verifyGenerationReplicas(context.Background(), containerPeer{client: client}, "web", swarm, svc); (err == nil) != tc.ok {
			t.Fatal("副本核验结果与预期不符", tc.raw, err)
		}
	}
}
