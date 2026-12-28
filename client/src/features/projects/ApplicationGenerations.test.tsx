import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationGenerations, generationsSchema } from "./ApplicationGenerations";

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));

const activity = vi.hoisted(() =>
  vi.fn(() => ({
    items: [] as { active: boolean; action: string; scope: { applicationId: string } }[],
  })),
);
vi.mock("@/shared/operations/activity", () => ({ useOperationActivity: activity }));

const active = { id: "release-current", phase: "active" };
const previous = { id: "release-old", phase: "retained" };
const pending = { id: "release-new", phase: "preparing" };
const cleanup = 'data-ops-guide-action="application_generation_cleanup"';
const recover = 'data-ops-guide-action="application_generation_recover"';

function render(records?: object, error: Error | null = null) {
  const applicationId = "deployment-one";
  const data = records && generationsSchema.parse({ applicationId, ...records });
  return renderToStaticMarkup(
    <IqujiOverlayProvider>
      <IqujiNotificationProvider closeLabel="关闭">
        <ApplicationGenerations
          applicationId={applicationId}
          snapshot={{ data, error, refetch: vi.fn() }}
        />
      </IqujiNotificationProvider>
    </IqujiOverlayProvider>,
  );
}

describe("运行状态中的发布版本", () => {
  it("初次加载、空记录和只剩清理时间时整行隐藏", () => {
    for (const data of [undefined, {}, { lastCleanup: { generationId: "old" } }]) {
      expect(render(data)).not.toContain("发布代际");
      expect(render(data)).not.toContain("当前版本");
    }
  });

  it("当前版本仅展示状态，不显示独立区块标题和操作按钮", () => {
    const html = render({ current: active });
    expect(html).toContain(active.id);
    expect(html).toContain("已就绪");
    expect(html).not.toContain("<h2");
    expect(html).not.toContain(cleanup);
    expect(html).not.toContain(recover);
  });

  it("保留版本可清理，提示切换访问入口", () => {
    const html = render({ current: active, previous });
    expect(html).toContain(previous.id);
    expect(html).toContain("不再接收请求");
    expect(html).toContain(cleanup);
    expect(html).not.toContain(recover);
  });

  it("未完成的版本可继续发布或清理，首次发布时不显示虚构的当前版本", () => {
    const html = render({ pending });
    expect(html).not.toContain("当前版本");
    expect(html).toContain(cleanup);
    expect(html).toContain(recover);
  });

  it("发布任务正在检查副本时隐藏清理和恢复", () => {
    activity.mockReturnValueOnce({
      items: [
        { active: true, action: "deploy_application", scope: { applicationId: "deployment-one" } },
      ],
    });
    const html = render({ pending: { ...pending, phase: "checking" } });
    expect(html).toContain("正在检查副本");
    expect(html).not.toContain(cleanup);
    expect(html).not.toContain(recover);
  });

  it("副本检查中断后可恢复，其他部署的任务不影响当前操作", () => {
    activity.mockReturnValueOnce({
      items: [
        { active: true, action: "deploy_application", scope: { applicationId: "deployment-two" } },
      ],
    });
    const html = render({ pending: { ...pending, phase: "checking" } });
    expect(html).toContain("发布未完成");
    expect(html).toContain(cleanup);
    expect(html).toContain(recover);
  });

  it("待恢复的当前版本只展示一行，不提供清理", () => {
    const html = render({ current: { ...active, recoveryRequired: true } });
    expect(html.match(/class="ops-runtime-generation"/g)).toHaveLength(1);
    expect(html).not.toContain("已就绪");
    expect(html).toContain(recover);
    expect(html).not.toContain(cleanup);
  });

  it("读取异常时保留错误反馈", () => {
    const html = render(undefined, new Error("request failed"));
    expect(html).toContain("无法读取发布版本");
    expect(html).not.toContain("当前版本");
  });
});
