package main

import (
	"github.com/haydardsx/iquji-community-ops/server/pkg/pluginsdk"
	"testing"
)

func TestApprovedStateSurvivesRestartAndRevocation(t *testing.T) {
	dir := t.TempDir()
	e, err := loadExample(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err = e.Configure(t.Context(), pluginsdk.Object{}, []string{"echo"}); err != nil {
		t.Fatal(err)
	}
	if err = e.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	e, err = loadExample(dir)
	if err != nil {
		t.Fatal(err)
	}
	if value, err := e.Invoke(t.Context(), "echo", pluginsdk.Object{"message": "示例"}); err != nil || value["message"] != "示例" {
		t.Fatal("重启丢失已批准状态", err)
	}
	if err = e.Configure(t.Context(), pluginsdk.Object{}, nil); err != nil {
		t.Fatal(err)
	}
	e, err = loadExample(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = e.Invoke(t.Context(), "echo", pluginsdk.Object{"message": "示例"}); err == nil {
		t.Fatal("重启后恢复了已撤销权限")
	}
}
