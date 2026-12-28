import {
  IqujiAlert,
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Server } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { zhCN } from "@/shared/i18n/locales/zh-CN";
import { FormDialog } from "@/shared/ui/form-dialog";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  saveServerConnection,
  testServerConnection,
  trustServerConnection,
} from "./connection-api";
import { ServerConnectionDialog } from "./ServerConnectionDialog";

type Mutation = {
  mutationFn: (task: "save" | "test" | "trust") => Promise<void>;
  onError: (error: Error) => void;
};
const state = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  mutations: [] as Mutation[],
  pending: false,
  mutate: vi.fn(),
  close: vi.fn(),
  notify: vi.fn(),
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
    return { mutate: state.mutate, isPending: state.pending };
  },
}));
vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  useIqujiNotification: () => ({ open: state.notify }),
}));
vi.mock("@/shared/i18n", () => ({
  useI18n: () => ({ t: (key: string) => zhCN[key as keyof typeof zhCN] ?? key }),
}));
vi.mock("@/shared/api/client", () => ({
  errorMessage: (error: Error) => error.message,
}));
vi.mock("@/features/domains/use-entity-editor-guard", () => ({
  useEntityEditorGuard: vi.fn(() => ({ close: state.close, confirmation: null })),
}));
vi.mock("@/features/servers/connection-api", () => ({
  saveServerConnection: vi.fn(),
  testServerConnection: vi.fn(),
  trustServerConnection: vi.fn(),
}));

const server: Server = {
  id: "server_test",
  name: "示例服务器",
  publicHost: "192.0.2.20",
  port: 22,
  sshUser: "root",
  status: "idle",
  connectionProxy: {
    mode: "manual",
    url: "http://127.0.0.1:7890",
    hasCredentials: true,
  },
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const identity = {
  fingerprint: "SHA256:example-current-host-key",
  previousFingerprint: "SHA256:example-previous-host-key",
  trusted: false,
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
  if (!node) throw new Error("缺少预期的连接代理控件");
  return node.props;
}
function render(overrides: Partial<Parameters<typeof ServerConnectionDialog>[0]> = {}) {
  state.cursor = 0;
  state.mutations = [];
  const tree = ServerConnectionDialog({
    server,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    ...overrides,
  });
  const nodes = elements(tree);
  const dialog = requiredProps(nodes.find((node) => node.type === FormDialog));
  nodes.push(...elements(dialog.actions));
  return {
    nodes,
    dialog,
    button: (label: string) =>
      requiredProps(
        nodes.find((node) => node.type === IqujiButton && text(node.props.children) === label),
      ),
    inputs: nodes.filter((node) => node.type === IqujiInput).map((node) => node.props),
    selects: nodes.filter((node) => node.type === IqujiSelect).map((node) => node.props),
  };
}
function mutation() {
  const current = state.mutations[0];
  if (!current) throw new Error("缺少预期的连接代理操作");
  return current;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.values = [];
  state.pending = false;
  vi.mocked(saveServerConnection).mockResolvedValue(server.connectionProxy ?? { mode: "direct" });
});

it("按参考顺序展示标准居中对话框、代理地址和身份验证区域", () => {
  const view = render();
  expect(view.dialog).toMatchObject({ size: "md", className: "ops-server-connection-dialog" });
  expect(view.dialog.width).toBeUndefined();
  expect(view.dialog.height).toBeUndefined();
  expect(view.dialog.style).toBeUndefined();
  expect(text(view.dialog.title)).toBe("连接代理 · 示例服务器");
  expect(
    view.nodes.filter((node) => node.type === IqujiField).map((node) => node.props.label),
  ).toEqual(["代理模式", "代理服务器地址", "身份验证"]);
  expect(view.inputs[0]).toMatchObject({
    value: "http://127.0.0.1:7890",
    placeholder: "http://127.0.0.1:7890",
    className: "ops-server-connection-form__address",
    spellCheck: false,
  });
  expect(view.nodes.filter((node) => node.type === "hr")).toHaveLength(1);
  expect(view.button("保存").variant).toBeUndefined();
});

it("仅提供真实的直连和手动模式，已保存配置可测试且无需再次保存", () => {
  const view = render();
  expect(view.selects[0].options.map((option: { value: string }) => option.value)).toEqual([
    "direct",
    "manual",
  ]);
  expect(view.button("保存").disabled).toBe(true);
  expect(view.button("测试已保存的连接").disabled).toBe(false);
  view.button("测试已保存的连接").onClick();
  expect(state.mutate).toHaveBeenCalledWith("test");
  expect(view.inputs).toHaveLength(1);
});

it("更换凭据时使用双列且不回显保存的用户名或密码", () => {
  let view = render();
  view.selects[1].onValueChange("replace");
  view = render();
  expect(
    view.nodes.find((node) => node.props.className === "ops-server-connection-form__credentials"),
  ).toBeDefined();
  expect(view.inputs[1]).toMatchObject({
    value: "",
    placeholder: "用户名",
    autoComplete: "off",
  });
  expect(view.inputs[2]).toMatchObject({
    value: "",
    placeholder: "密码",
    autoComplete: "new-password",
    type: "password",
  });
});

it.each([
  "keep",
  "clear",
  "replace",
] as const)("手动模式保存继续使用真实 %s 凭据语义并清理地址两侧空白", async (action) => {
  render();
  state.values[2] = "  http://127.0.0.1:7891  ";
  state.values[3] = action;
  state.values[4] = "example-user";
  state.values[5] = "example-password";
  render();
  await mutation().mutationFn("save");
  expect(saveServerConnection).toHaveBeenCalledWith(server.id, {
    mode: "manual",
    url: "http://127.0.0.1:7891",
    credentials:
      action === "replace"
        ? { action, username: "example-user", password: "example-password" }
        : { action },
  });
});

it("切换直连时不传代理地址并清除凭据", async () => {
  let view = render();
  view.selects[0].onValueChange("direct");
  view = render();
  expect(view.inputs).toHaveLength(0);
  expect(view.selects).toHaveLength(1);
  expect(view.button("保存").disabled).toBe(false);
  expect(view.button("测试已保存的连接").disabled).toBe(true);
  await mutation().mutationFn("save");
  expect(saveServerConnection).toHaveBeenCalledWith(server.id, {
    mode: "direct",
    url: undefined,
    credentials: { action: "clear" },
  });
});

it.each([
  ["", ""],
  ["example-user", ""],
  ["", "example-password"],
])("替换凭据缺少用户名或密码时禁止保存", (username, password) => {
  render();
  state.values[3] = "replace";
  state.values[4] = username;
  state.values[5] = password;
  expect(render().button("保存").disabled).toBe(true);
});

it("地址变更或操作进行中时保留关闭保护并禁用相关操作", () => {
  let view = render();
  view.inputs[0].onChange({ currentTarget: { value: "http://127.0.0.1:7891" } });
  view = render();
  expect(view.button("测试已保存的连接").disabled).toBe(true);
  expect(vi.mocked(useEntityEditorGuard).mock.lastCall?.[0]).toMatchObject({
    open: true,
    dirty: true,
    pending: false,
  });
  view.dialog.onOpenChange(false);
  expect(state.close).toHaveBeenCalledOnce();
  state.pending = true;
  view = render();
  expect(view.button("保存").disabled).toBe(true);
  expect(view.inputs.every((input) => input.disabled)).toBe(true);
  expect(view.selects.every((select) => select.disabled)).toBe(true);
  expect(vi.mocked(useEntityEditorGuard).mock.lastCall?.[0].pending).toBe(true);
});

it("成功保存清除敏感草稿与主机身份并直接关闭，不触发放弃确认", async () => {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render();
  state.values[3] = "replace";
  state.values[4] = "example-user";
  state.values[5] = "example-password";
  state.values[6] = identity;
  render({ onSaved, onClose });
  await mutation().mutationFn("save");
  expect(state.values.slice(3, 7)).toEqual(["keep", "", "", undefined]);
  expect(onSaved).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  expect(state.close).not.toHaveBeenCalled();
  expect(state.notify).toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
});

it("测试连接及信任继续绑定当前服务器和实际返回的 SSH 指纹", async () => {
  vi.mocked(testServerConnection).mockResolvedValue(identity);
  vi.mocked(trustServerConnection).mockResolvedValue({ ...identity, trusted: true });
  const onSaved = vi.fn();
  render({ onSaved });
  await mutation().mutationFn("test");
  expect(testServerConnection).toHaveBeenCalledWith(server.id);
  const view = render({ onSaved });
  const alert = requiredProps(view.nodes.find((node) => node.type === IqujiAlert));
  expect(alert.tone).toBe("warning");
  expect(text(alert.children)).toContain(identity.previousFingerprint);
  expect(text(alert.children)).toContain(identity.fingerprint);
  view.button("已核对，信任此指纹").onClick();
  expect(state.mutate).toHaveBeenCalledWith("trust");
  await mutation().mutationFn("trust");
  expect(trustServerConnection).toHaveBeenCalledWith(server.id, identity.fingerprint);
  expect(onSaved).toHaveBeenCalledOnce();
});

it("保存失败展示原错误，保持对话框和草稿", () => {
  const onClose = vi.fn();
  render({ onClose });
  mutation().onError(new Error("示例连接失败"));
  const view = render({ onClose });
  const error = requiredProps(view.nodes.find((node) => node.type === RequestErrorNotice));
  expect(error.message).toBe("示例连接失败");
  expect(view.dialog.open).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
});
