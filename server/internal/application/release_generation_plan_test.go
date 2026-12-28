package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestMaintenanceReleaseUpdatesPhysicalGenerationIdentity(t *testing.T) {
	app := domain.Object{"deploymentGenerations": domain.Object{"current": domain.Object{"id": "old", "services": []domain.Object{{"slotKey": "web", "serviceName": "web-g-old"}}}}}
	plan := domain.Object{"id": "maintenance", "buildSnapshot": domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "web", "serviceName": "web-g-old", "logicalServiceName": "web"}}, "swarmRuntime": domain.Object{"replicas": domain.Object{"web": 3}}}}
	rememberMaintenanceGeneration(app, plan)
	current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
	if current["id"] != "maintenance" || objectSlice(current["services"])[0]["replicas"] != 3 {
		t.Fatal("维护发布后当前代仍引用旧发布标签或副本数")
	}
}
