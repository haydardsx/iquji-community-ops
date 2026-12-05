import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { SECRET_ASSETS_QUERY_KEY, SECRET_TAGS_QUERY_KEY } from "./api";
import { SecretTagsDrawer } from "./SecretTagsDrawer";

vi.mock("@/shared/ui/expandable-form-dialog", () => ({
  ExpandableFormDialog: ({
    open,
    title,
    description,
    children,
  }: {
    open: boolean;
    title: ReactNode;
    description?: ReactNode;
    children?: ReactNode;
  }) =>
    open ? (
      <div data-testid="expandable-form-dialog">
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
        {children}
      </div>
    ) : null,
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({
    isPending: false,
    submit: vi.fn(),
    cancelPending: vi.fn(),
    reset: vi.fn(),
  }),
}));

describe("SecretTagsDrawer 管理标签弹窗", () => {
  it("以紧凑输入栏、关联计数与标签芯片呈现标签清单", () => {
    const client = new QueryClient();
    client.setQueryData(SECRET_TAGS_QUERY_KEY, {
      items: [
        { id: "tag_prod", name: "production", createdAt: "2026-01-01T00:00:00Z" },
        { id: "tag_idle", name: "archive", createdAt: "2026-01-01T00:00:00Z" },
      ],
    });
    client.setQueryData(SECRET_ASSETS_QUERY_KEY, {
      items: [
        {
          id: "secret_1",
          name: "deploy-token",
          kind: "generic",
          secretRef: "sec_1",
          tagIds: ["tag_prod"],
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <SecretTagsDrawer open onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="expandable-form-dialog"');
    expect(html).toContain("ops-tag-editor-bar");
    expect(html).toContain("ops-secret-tag-row");
    expect(html).toContain("production");
    expect(html).toContain("1 项凭据");
    expect(html).toContain("archive");
    expect(html).toContain("未使用");
    expect(html).toContain('data-ops-guide-action="secret.tags"');
    expect(html).toContain('data-ops-guide-field="secret.tagName"');
    expect(html).toContain('data-ops-guide-action="secret.tag.edit"');
    expect(html).toContain('data-ops-guide-action="secret.tag.delete"');
  });
});
