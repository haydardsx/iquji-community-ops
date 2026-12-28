package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
)

func TestPublishedPortsPreserveConcurrentApplicationSave(t *testing.T) {
	existing := domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "web"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 80, "publishedPort": 8081}}}, "swarmRuntime": domain.Object{"replicas": domain.Object{"web": 2}}}
	input := domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "web"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 8080}}}, "swarmRuntime": domain.Object{"replicas": domain.Object{"web": 3}}}
	next := cloneObject(input)
	if err := preservePublishedPorts(existing, next, input); err != nil {
		t.Fatal(err)
	}
	runtime := deploymentRuntime(next)
	if numberValue(objectSlice(runtime["ports"])[0]["publishedPort"]) != 8081 || numberValue(objectSlice(runtime["services"])[0]["replicas"]) != 3 {
		t.Fatal("保存应用配置覆盖了插件管理的端口")
	}
	input = domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "web"}}, "containerConfig": domain.Object{"ports": []domain.Object{}}}
	if err := preservePublishedPorts(existing, cloneObject(input), input); err == nil {
		t.Fatal("删除仍有公开映射的端口未阻断")
	}
}

func TestPublishedPortsPatchRejectsStaleAndPreservesOtherFields(t *testing.T) {
	existing := domain.Object{"runtimeKind": "swarm", "updatedAt": "revision-2", "deploymentManagerServerId": "target", "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 80, "publishedPort": 8080}}}}
	port := 8081
	patch := PublishedPortsPatch{ExpectedUpdatedAt: "revision-1", Ports: []PublishedPortUpdate{{PortName: "web", PublishedPort: &port}}}
	if err := applyPublishedPortPatch(existing, cloneObject(existing), patch); err == nil {
		t.Fatal("旧版本覆盖未阻断")
	}
	patch.ExpectedUpdatedAt = "revision-2"
	result := cloneObject(existing)
	if err := applyPublishedPortPatch(existing, result, patch); err != nil {
		t.Fatal(err)
	}
	if result["deploymentManagerServerId"] != "target" || numberValue(objectSlice(objectMapFromAny(result["containerConfig"])["ports"])[0]["publishedPort"]) != 8081 {
		t.Fatal("窄补丁修改了其他配置或未生效")
	}
	if numberValue(objectSlice(objectMapFromAny(existing["containerConfig"])["ports"])[0]["publishedPort"]) != 8080 {
		t.Fatal("补丁修改了原始快照")
	}
	patch.Ports[0].PublishedPort = nil
	if err := applyPublishedPortPatch(existing, result, patch); err != nil {
		t.Fatal(err)
	}
	if objectSlice(objectMapFromAny(result["containerConfig"])["ports"])[0]["publishedPort"] != nil {
		t.Fatal("显式清空失败")
	}
}

func TestPublishedPortsRequireDeclaredPortName(t *testing.T) {
	existing := domain.Object{"updatedAt": "rev", "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 80}}}}
	for _, name := range []string{"", "other"} {
		patch := PublishedPortsPatch{ExpectedUpdatedAt: "rev", Ports: []PublishedPortUpdate{{PortName: name}}}
		if err := applyPublishedPortPatch(existing, cloneObject(existing), patch); err == nil {
			t.Fatal("允许修改未声明的端口")
		}
	}
}
