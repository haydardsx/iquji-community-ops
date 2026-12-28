import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { PluginOperation, PluginPackage } from "@/contracts/plugins";
import { renderToStaticMarkup } from "@/test/render";
import { PluginInstanceConfirmDialog } from "./PluginInstanceConfirmDialog";

type Dialog = {
  title?: string;
  onOpenChange: (open: boolean) => void;
  onConfirm?: () => void;
  children: ReactNode;
  actions?: ReactNode;
};
type Action = { variant: string; disabled?: boolean; onClick: () => void; children: ReactNode };
type Permission = {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (event: { target: { checked: boolean } }) => void;
};
const state = vi.hoisted(() => ({
  kind: "",
  dialog: undefined as Dialog | undefined,
  buttons: [] as Action[],
  permissions: [] as Permission[],
}));
vi.mock("@iquji-community/web-component/patterns", () => ({
  IqujiConfirmDialog: (props: Dialog) => {
    state.kind = "danger";
    state.dialog = props;
    return <>{props.children}</>;
  },
}));
vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: (props: Dialog) => {
    state.kind = "dialog";
    state.dialog = props;
    return (
      <>
        {props.children}
        {props.actions}
      </>
    );
  },
  IqujiButton: (props: Action) => {
    state.buttons.push(props);
    return <span>{props.children}</span>;
  },
  IqujiSwitch: (props: Permission) => {
    state.permissions.push(props);
    return <span>{props.label}</span>;
  },
}));
vi.mock("@iquji-community/web-component/patterns", () => ({
  IqujiConfirmDialog: (props: Dialog) => {
    state.kind = "danger";
    state.dialog = props;
    return <>{props.children}</>;
  },
}));
beforeEach(() => {
  state.kind = "";
  state.dialog = undefined;
  state.buttons = [];
  state.permissions = [];
});

function renderAction(action: PluginOperation["action"], isPending = false) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  renderToStaticMarkup(
    <PluginInstanceConfirmDialog
      pending={{ serverId: "server_one", input: { action } }}
      serverList={[]}
      editable={false}
      retryInstall={false}
      config="{}"
      bindings="[]"
      permissions={[]}
      isPending={isPending}
      failure={null}
      onConfig={vi.fn()}
      onBindings={vi.fn()}
      onPermissions={vi.fn()}
      onClose={onClose}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm, onClose };
}

it.each([
  "install_plugin",
  "configure_plugin",
  "upgrade_plugin",
  "start_plugin",
] as const)("%s 通过普通主操作提交，仍由原回调执行", (action) => {
  const callbacks = renderAction(action);
  expect(state.kind).toBe("dialog");
  expect(callbacks.onConfirm).not.toHaveBeenCalled();
  state.buttons.find((button) => button.variant === "primary")?.onClick();
  expect(callbacks.onConfirm).toHaveBeenCalledOnce();
  state.buttons.find((button) => button.variant === "secondary")?.onClick();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});
it.each(["stop_plugin", "uninstall_plugin"] as const)("%s 保留危险确认", (action) => {
  const callbacks = renderAction(action);
  expect(state.kind).toBe("danger");
  state.dialog?.onConfirm?.();
  expect(callbacks.onConfirm).toHaveBeenCalledOnce();
});
it("提交期间禁止重复提交和关闭", () => {
  const callbacks = renderAction("configure_plugin", true);
  expect(state.buttons.every((button) => button.disabled)).toBe(true);
  state.dialog?.onOpenChange(false);
  expect(callbacks.onClose).not.toHaveBeenCalled();
});

it.each([
  "zh-CN",
  "en-US",
] as const)("启用构建以明确操作确认，不重复展示能力开关（%s）", (locale) => {
  const onConfirm = vi.fn();
  const pkg: PluginPackage = {
    id: "package_one",
    builtin: true,
    digest: "builtin",
    manifest: {
      id: "iquops-deploy",
      name: "Project deployment",
      version: "1.0.0",
      protocolVersion: 1,
      capabilities: [],
      permissions: [],
      dependencies: [],
      configSchema: {},
      actions: [],
      reversible: true,
    },
  };
  renderToStaticMarkup(
    <PluginInstanceConfirmDialog
      pending={{
        serverId: "server_one",
        input: { action: "configure_plugin", instanceId: "instance_one" },
        intent: "enable-build",
        instance: {
          id: "instance_one",
          serverId: "server_one",
          pluginId: "iquops-deploy",
          packageId: "package_one",
          version: "1.0.0",
          status: "running",
          config: { role: "runtime" },
          permissions: [],
        },
      }}
      pkg={pkg}
      serverList={[]}
      editable
      retryInstall={false}
      config='{"role":"build"}'
      bindings="[]"
      permissions={[]}
      isPending={false}
      failure={null}
      onConfig={vi.fn()}
      onBindings={vi.fn()}
      onPermissions={vi.fn()}
      onClose={vi.fn()}
      onConfirm={onConfirm}
    />,
    locale,
  );
  const label = locale === "zh-CN" ? "启用构建" : "Enable builds";
  expect(state.dialog?.title).toBe(label);
  const primary = state.buttons.find((button) => button.variant === "primary");
  expect(primary?.children).toBe(label);
  expect(state.permissions).toHaveLength(0);
  primary?.onClick();
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  ["install_plugin", "zh-CN"],
  ["start_plugin", "zh-CN"],
  ["install_plugin", "en-US"],
  ["start_plugin", "en-US"],
] as const)("监控 %s 的标题和确认按钮均为启用监控（%s）", (action, locale) => {
  const onConfirm = vi.fn();
  const pkg: PluginPackage = {
    id: "package_health",
    builtin: true,
    digest: "builtin",
    manifest: {
      id: "iquops-health",
      name: "Server monitoring",
      version: "1.0.0",
      protocolVersion: 1,
      capabilities: ["host-monitoring"],
      permissions: [],
      dependencies: [],
      configSchema: {},
      actions: [],
      reversible: true,
    },
  };
  const html = renderToStaticMarkup(
    <PluginInstanceConfirmDialog
      pending={{ serverId: "server_one", input: { action } }}
      pkg={pkg}
      serverList={[]}
      editable={action === "install_plugin"}
      retryInstall={false}
      config="{}"
      bindings="[]"
      permissions={[]}
      isPending={false}
      failure={null}
      onConfig={vi.fn()}
      onBindings={vi.fn()}
      onPermissions={vi.fn()}
      onClose={vi.fn()}
      onConfirm={onConfirm}
    />,
    locale,
  );
  const label = locale === "zh-CN" ? "启用监控" : "Enable monitoring";
  expect(state.dialog?.title).toBe(label);
  expect(html).toContain(locale === "zh-CN" ? "安装并纳管" : "only if one is missing");
  expect(html).toContain(locale === "zh-CN" ? "核验身份后直接接管" : "verifies its identity");
  const primary = state.buttons.find((button) => button.variant === "primary");
  expect(primary?.children).toBe(label);
  expect(onConfirm).not.toHaveBeenCalled();
  primary?.onClick();
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  "install_plugin",
  "upgrade_plugin",
] as const)("外部插件 %s 只使用明确选择的权限，升级新增权限不可勾选", (action) => {
  const onPermissions = vi.fn();
  const previous = action === "upgrade_plugin" ? ["resources-read"] : [];
  const pkg: PluginPackage = {
    id: "package_external",
    builtin: false,
    digest: "sha256:example",
    manifest: {
      id: "example-plugin",
      name: "Example",
      version: "2.0.0",
      protocolVersion: 1,
      capabilities: [],
      permissions: ["resources-read", "secret-read"],
      dependencies: [],
      configSchema: {},
      actions: [],
      reversible: true,
    },
  };
  renderToStaticMarkup(
    <PluginInstanceConfirmDialog
      pending={{
        serverId: "server_one",
        input: { action },
        instance:
          action === "upgrade_plugin"
            ? {
                id: "instance_external",
                serverId: "server_one",
                pluginId: "example-plugin",
                packageId: "package_external_old",
                version: "1.0.0",
                status: "running",
                config: {},
                permissions: previous,
              }
            : undefined,
      }}
      pkg={pkg}
      serverList={[]}
      editable
      retryInstall={false}
      config="{}"
      bindings="[]"
      permissions={previous}
      isPending={false}
      failure={null}
      onConfig={vi.fn()}
      onBindings={vi.fn()}
      onPermissions={onPermissions}
      onClose={vi.fn()}
      onConfirm={vi.fn()}
    />,
  );
  expect(state.permissions).toHaveLength(2);
  const [status, secret] = state.permissions;
  expect(status.checked).toBe(action === "upgrade_plugin");
  expect(secret.checked).toBe(false);
  expect(secret.disabled).toBe(action === "upgrade_plugin");
  expect(onPermissions).not.toHaveBeenCalled();
  secret.onChange({ target: { checked: true } });
  if (action === "upgrade_plugin") expect(onPermissions).not.toHaveBeenCalled();
  else expect(onPermissions.mock.lastCall?.[0]([])).toEqual(["secret-read"]);
});
