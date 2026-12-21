package application

import (
	"context"
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type fakeReadOnlyPluginSummaryExecutor struct {
	result domain.Object
	inputs []PluginExecutionInput
}

func (e *fakeReadOnlyPluginSummaryExecutor) Execute(context.Context, PluginExecutionInput) (domain.Object, error) {
	return nil, errors.New("不应走写操作执行器")
}

func (e *fakeReadOnlyPluginSummaryExecutor) ExecuteReadOnlyPluginAction(_ context.Context, input PluginExecutionInput) (domain.Object, error) {
	e.inputs = append(e.inputs, input)
	return e.result, nil
}

func TestPluginHomeSummarySchemaRejectsInvalidPluginData(t *testing.T) {
	valid := domain.Object{
		"status":  "ready",
		"summary": "摘要",
		"metric":  domain.Object{"value": "3", "label": "节点"},
		"target":  domain.Object{"kind": "workspace"},
		"items":   []domain.Object{{"id": "node-one", "label": "节点一", "secondary": "运行中"}},
	}
	if err := plugins.ValidateValue(pluginHomeSummarySchema, valid); err != nil {
		t.Fatalf("合法首页摘要未通过 schema: %v", err)
	}
	for _, result := range []domain.Object{
		{"status": "success"},
		{"status": "ready", "privateData": "不可暴露"},
		{"status": "ready", "metric": domain.Object{"value": "3"}},
	} {
		if err := plugins.ValidateValue(pluginHomeSummarySchema, result); err == nil {
			t.Fatalf("非法首页摘要通过 schema: %#v", result)
		}
	}
}

func TestPluginHomeCardOmitsOptionalSummaryWhenUnavailable(t *testing.T) {
	card := pluginHomeCardObject(plugins.Manifest{ID: "example-echo"}, plugins.HomeCard{ID: "summary", Title: "摘要", DefaultSize: "small"}, domain.Object{
		"status": "ready",
		"metric": domain.Object{"value": "0", "label": ""},
		"items":  []domain.Object{},
		"target": pluginHomeTarget("example-echo", ""),
	})
	if _, ok := card["summary"]; ok {
		t.Fatalf("空摘要应省略，而不是序列化为 null: %#v", card)
	}
}
