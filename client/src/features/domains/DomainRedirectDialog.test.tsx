import { IqujiAlert, IqujiButton, IqujiField, IqujiSelect } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Domain, DomainRedirect, Server } from "@/contracts/types";
import { zhCN } from "@/shared/i18n/locales/zh-CN";
import { FormDialog } from "@/shared/ui/form-dialog";
import { runDomainRedirect, saveDomainRedirect } from "./api";
import { DomainRedirectDialog } from "./DomainRedirectDialog";
import { useEntityEditorGuard } from "./use-entity-editor-guard";

type Mutation = { mutationFn: (action?: any) => unknown; onSuccess: () => Promise<void> };
const state = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  mutations: [] as Mutation[],
  pending: false,
  logOpen: false,
  save: vi.fn(),
  run: vi.fn(),
  close: vi.fn(),
  submit: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = state.cursor++;
    if (index >= state.values.length)
      state.values[index] = typeof initial === "function" ? initial() : initial;
    return [state.values[index], (next: unknown) => (state.values[index] = next)];
  },
}));
vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: Mutation) => {
    state.mutations.push(options);
    return {
      mutate: state.mutations.length === 1 ? state.save : state.run,
      isPending: state.pending,
      error: null,
    };
  },
}));
vi.mock("@/shared/i18n", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string>) =>
      (zhCN[key as keyof typeof zhCN] ?? key).replace(
        /\{(\w+)\}/g,
        (token, key) => values?.[key] ?? token,
      ),
  }),
}));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ submit: state.submit }),
}));
vi.mock("@/shared/ui/operation-log-drawer", () => ({
  useOperationLogOpen: () => state.logOpen,
}));
vi.mock("@/shared/ui/use-operation-feedback", () => ({
  useOperationNotice: () => vi.fn(),
  useOperationError: vi.fn(),
}));
vi.mock("@/features/domains/use-entity-editor-guard", () => ({
  useEntityEditorGuard: vi.fn(() => ({ close: state.close, confirmation: null })),
}));
vi.mock("@/features/domains/api", () => ({
  saveDomainRedirect: vi.fn(),
  runDomainRedirect: vi.fn(),
}));

const source: Domain = {
  id: "domain-source",
  name: "demo.example.test",
  certificateId: "certificate-example",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const target = { ...source, id: "domain-target", name: "www.example.test" };
const server: Server = {
  id: "server-example",
  name: "示例网关",
  publicHost: "192.0.2.10",
  createdAt: source.createdAt,
  updatedAt: source.updatedAt,
};
const redirect: DomainRedirect = {
  targetDomainId: target.id,
  gatewayServerId: server.id,
  scheme: "http",
  mode: "temporary",
};

function elements(node: ReactNode): ReactElement<any>[] {
  return Children.toArray(node).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child)
      ? [child, ...elements(child.props.children)]
      : [],
  );
}
function text(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child) ? text(child.props.children) : String(child),
    )
    .join("");
}
function requiredProps(node?: ReactElement<any>) {
  if (!node) throw new Error("缺少预期的域名跳转控件");
  return node.props;
}
function render(overrides: Partial<Parameters<typeof DomainRedirectDialog>[0]> = {}) {
  state.cursor = 0;
  state.mutations = [];
  const tree = DomainRedirectDialog({
    source,
    domains: [source, target],
    servers: [server],
    onClose: vi.fn(),
    onSaved: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
  const nodes = elements(tree);
  const dialog = requiredProps(nodes.find((node) => node.type === FormDialog));
  nodes.push(...elements(dialog.actions));
  return {
    nodes,
    dialog,
    confirmation: requiredProps(nodes.find((node) => node.type === IqujiConfirmDialog)),
    button: (label: string) =>
      requiredProps(
        nodes.find((node) => node.type === IqujiButton && text(node.props.children) === label),
      ),
    selects: nodes.filter((node) => node.type === IqujiSelect).map((node) => node.props),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.values = [];
  state.pending = false;
  state.logOpen = false;
});

it("使用标准居中对话框，保留来源标记并按参考顺序展示双列表单和预览", () => {
  const view = render({ source: { ...source, redirect } });
  expect(view.dialog).toMatchObject({ size: "md", className: "ops-domain-redirect-dialog" });
  expect(view.dialog.width).toBeUndefined();
  expect(view.dialog.style).toBeUndefined();
  expect(text(view.dialog.description)).toBe(source.name);
  expect(
    view.nodes.filter((node) => node.type === IqujiField).map((node) => node.props.label),
  ).toEqual(["目标域名", "目标协议", "网关服务器", "跳转方式"]);
  const preview = view.nodes.find((node) => node.props.className === "ops-domain-redirect-preview");
  expect(preview?.props["aria-live"]).toBe("polite");
  expect(text(preview?.props.children)).toContain(`http://${target.name}`);
  expect(text(preview?.props.children)).toContain("临时跳转 · 示例网关");
  view.dialog.onOpenChange(false);
  expect(state.close).toHaveBeenCalledOnce();
});

it("新草稿可以保存但不能直接发布，自身域名仅允许 HTTPS", () => {
  const view = render();
  expect(view.button("保存").disabled).toBe(false);
  expect(view.button("发布跳转").disabled).toBe(true);
  expect(view.selects[1].options).toEqual([{ value: "https", label: "HTTPS" }]);
  view.button("保存").onClick();
  expect(state.save).toHaveBeenCalledOnce();
  expect(state.submit).not.toHaveBeenCalled();
});

it("未绑定证书时不能选择自身域名，缺少目标时禁止保存或发布", () => {
  const view = render({ source: { ...source, certificateId: undefined } });
  expect(view.selects[0].options).toEqual([{ value: target.id, label: target.name }]);
  expect(view.button("保存").disabled).toBe(true);
  expect(view.button("发布跳转").disabled).toBe(true);
});

it("修改目标后预览同步更新，并继续向编辑保护传递 dirty 状态", () => {
  let view = render({ source: { ...source, redirect } });
  view.selects[0].onValueChange(source.id);
  view = render({ source: { ...source, redirect } });
  const preview = view.nodes.find((node) => node.props.className === "ops-domain-redirect-preview");
  expect(text(preview?.props.children)).toContain(`https://${source.name}`);
  expect(view.button("发布跳转").disabled).toBe(true);
  expect(vi.mocked(useEntityEditorGuard).mock.lastCall?.[0]).toMatchObject({
    dirty: true,
    allowLogNavigation: true,
    pending: false,
  });
});

it.each([
  ["发布跳转", "apply", "apply_domain_redirect"],
  ["撤销并移除", "remove", "remove_domain_redirect"],
])("%s 先显示确认，再通过现有确认会话执行", async (label, action, operation) => {
  let view = render({ source: { ...source, redirect } });
  expect(view.button("保存").disabled).toBe(true);
  expect(view.button(label).disabled).toBe(false);
  view.button(label).onClick();
  expect(state.run).not.toHaveBeenCalled();
  view = render({ source: { ...source, redirect } });
  expect(view.confirmation.open).toBe(true);
  view.confirmation.onConfirm();
  expect(state.run).toHaveBeenCalledWith(action);
  await state.mutations[1].mutationFn(action);
  expect(state.submit).toHaveBeenCalledWith(
    expect.objectContaining({ action: operation, targetKind: "domain", targetId: source.id }),
  );
  const request = state.submit.mock.lastCall?.[0];
  request.create("request-example");
  expect(runDomainRedirect).toHaveBeenCalledWith(source.id, action, "request-example");
});

it("保存继续提交当前真实草稿，成功后刷新来源数据", async () => {
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render({ onSaved });
  await state.mutations[0].mutationFn();
  expect(saveDomainRedirect).toHaveBeenCalledWith(source.id, {
    targetDomainId: source.id,
    gatewayServerId: server.id,
    scheme: "https",
    mode: "permanent",
  });
  await state.mutations[0].onSuccess();
  expect(onSaved).toHaveBeenCalledOnce();
});

it("进行操作时禁用底栏，日志打开时隐藏编辑和二次确认", () => {
  state.pending = true;
  state.logOpen = true;
  const view = render({ source: { ...source, redirect } });
  expect(view.dialog.open).toBe(false);
  expect(view.confirmation.open).toBe(false);
  for (const label of ["保存", "发布跳转", "撤销并移除"])
    expect(view.button(label).disabled).toBe(true);
  expect(vi.mocked(useEntityEditorGuard).mock.lastCall?.[0].pending).toBe(true);
});

it("缺少网关或历史发布失败时继续显示对应诊断", () => {
  const view = render({
    servers: [],
    source: { ...source, redirectRuntime: { status: "failed", lastErrorCode: "GATEWAY_FAILED" } },
  });
  expect(
    view.nodes.filter((node) => node.type === IqujiAlert).map((node) => node.props.tone),
  ).toEqual(["warning", "danger"]);
  expect(view.button("保存").disabled).toBe(true);
  expect(view.button("发布跳转").disabled).toBe(true);
});
