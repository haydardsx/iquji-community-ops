import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { FormDialog } from "./form-dialog";

vi.mock("@iquji-community/web-component", () => ({
  IqujiDialog: ({
    className,
    children,
    actions,
    width,
  }: {
    className?: string;
    children?: ReactNode;
    actions?: ReactNode;
    width?: string;
  }) => (
    <div className={className} data-width={width}>
      {children}
      {actions}
    </div>
  ),
}));

it("统一样式钩子并透传原有尺寸与内容", () => {
  const html = renderToStaticMarkup(
    <FormDialog
      className="ops-domain-dialog"
      open
      title="域名跳转"
      width="560px"
      actions={<span>保存</span>}
    >
      <span>表单内容</span>
    </FormDialog>,
  );

  expect(html).toContain('class="ops-form-dialog ops-domain-dialog"');
  expect(html).toContain('data-width="560px"');
  expect(html).toContain("表单内容");
  expect(html).toContain("保存");
});
