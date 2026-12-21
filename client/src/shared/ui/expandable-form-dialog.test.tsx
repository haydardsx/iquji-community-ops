import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { ExpandableFormDialog } from "./expandable-form-dialog";

vi.mock("@iquji-community/web-component", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@iquji-community/web-component")>();
  return {
    ...actual,
    IqujiDialog: ({ title, children }: { title: string; children?: React.ReactNode }) => (
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    ),
  };
});

vi.mock("@iquji-community/web-component/patterns", () => {
  return {
    IqujiFormDialog: ({
      open,
      title,
      description,
      width,
      expanded,
      expandLabel,
      collapseLabel,
      closeLabel,
      children,
      actions,
    }: {
      open: boolean;
      title: string;
      description?: string;
      width?: string;
      expanded?: boolean;
      expandLabel?: string;
      collapseLabel?: string;
      closeLabel?: string;
      children?: React.ReactNode;
      actions?: React.ReactNode;
    }) => (
      <div
        data-open={String(open)}
        data-width={width}
        data-expanded={String(expanded)}
        data-expand-label={expandLabel}
        data-collapse-label={collapseLabel}
        data-close-label={closeLabel}
      >
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
        <div>{children}</div>
        <div>{actions}</div>
      </div>
    ),
  };
});

describe("ExpandableFormDialog 可伸缩表单弹窗", () => {
  it("简单表单默认不提供展开动作", () => {
    const html = renderToStaticMarkup(
      <ExpandableFormDialog open title="域名" onOpenChange={vi.fn()}>
        <span>输入域名</span>
      </ExpandableFormDialog>,
    );
    expect(html).toContain("输入域名");
    expect(html).not.toContain("data-expand-label");
  });

  it("透传本地化展开收起标签与默认弹窗宽度", () => {
    const html = renderToStaticMarkup(
      <ExpandableFormDialog
        expandable
        open
        title="新建示例表单"
        description="弹窗描述"
        width="560px"
        onOpenChange={vi.fn()}
        actions={<span>提交</span>}
      >
        <div>字段内容</div>
      </ExpandableFormDialog>,
    );
    expect(html).toContain('data-open="true"');
    expect(html).toContain('data-width="560px"');
    expect(html).toContain('data-expanded="false"');
    expect(html).toContain('data-expand-label="展开弹窗"');
    expect(html).toContain('data-collapse-label="收起弹窗"');
    expect(html).toContain('data-close-label="关闭"');
    expect(html).toContain("新建示例表单");
    expect(html).toContain("字段内容");
  });
});
