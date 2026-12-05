import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  type DependencyList,
  type EffectCallback,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { describe, expect, it, vi } from "vitest";
import type { Domain } from "@/contracts/types";
import { DomainRedirectDrawer } from "@/features/domains/DomainRedirectDrawer";
import { isEntityEditorLogNavigation } from "@/features/domains/use-entity-editor-guard";
import { renderToStaticMarkup } from "@/test/render";
import { pluginDeploymentEntries } from "./PluginDeploymentResources";
import { TinySLBRedirects } from "./TinySLBManagedAccess";
import { gatewaySectionSearch, TinySLBWorkspace } from "./TinySLBWorkspace";

const redirects = vi.hoisted(() => ({
  active: false,
  selected: null as Domain | null,
  items: [] as Domain[],
  effects: [] as (() => unknown)[],
}));

vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  const { useState: readState, useRef: readRef, useEffect: runEffect } = actual;
  return {
    ...actual,
    useState: (initial: unknown) =>
      redirects.active
        ? [
            redirects.selected,
            (next: Domain | null) => {
              redirects.selected = next;
            },
          ]
        : readState(initial),
    useRef: (initial: unknown) => (redirects.active ? { current: initial } : readRef(initial)),
    useEffect: (effect: EffectCallback, deps: DependencyList) =>
      redirects.active ? redirects.effects.push(effect) : runEffect(effect, deps),
  };
});

vi.mock("@tanstack/react-query", async (original) => {
  const actual = await original<typeof import("@tanstack/react-query")>();
  const query = actual.useQuery;
  return {
    ...actual,
    useQuery: (options: Parameters<typeof actual.useQuery>[0]) =>
      redirects.active ? { data: { items: redirects.items }, refetch: vi.fn() } : query(options),
  };
});

vi.mock("@/shared/i18n", async (original) => {
  const actual = await original<typeof import("@/shared/i18n")>();
  const readLocale = actual.useI18n;
  return {
    ...actual,
    useI18n: () => (redirects.active ? { t: (key: string) => key } : readLocale()),
  };
});

vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({
    isPending: false,
    submit: vi.fn(),
    cancelPending: vi.fn(),
    reset: vi.fn(),
  }),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

const timestamp = "2026-01-01T00:00:00Z";

function redirectView(domainId?: string) {
  redirects.active = true;
  try {
    const view = TinySLBRedirects({ gateways: [], domainId });
    for (const effect of redirects.effects.splice(0)) effect();
    return view;
  } finally {
    redirects.active = false;
  }
}

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

describe("TinySLBWorkspace 网关工作区布局", () => {
  it("域名深链和记忆定位只标记列表，配置按钮独立打开编辑且刷新不重新打开", () => {
    const domain = { id: "domain_example", name: "example.com" } as Domain;
    redirects.items = [domain];
    redirects.selected = null;
    const initial = redirectView(domain.id);
    expect(redirects.selected).toBeNull();
    const row = elements(initial).find((item) => item.props["data-ops-guide-domain"] === domain.id);
    expect(row?.props["data-selected"]).toBe(true);
    expect(elements(initial).some((item) => item.type === DomainRedirectDrawer)).toBe(false);
    const configure = elements(initial).find(
      (item) => item.props.children === "slb.configureRedirect",
    );
    (configure?.props.onClick as () => void)();
    const editing = elements(redirectView(domain.id)).find(
      (item) => item.type === DomainRedirectDrawer,
    );
    expect(editing?.props.source).toBe(domain);
    (editing?.props.onClose as () => void)();
    redirects.items = [{ ...domain }];
    redirectView(domain.id);
    expect(redirects.selected).toBeNull();
    redirectView("domain_missing");
    expect(redirects.selected).toBeNull();
  });

  it.each(["applications", "redirects"])("切换到 %s 关闭旧抽屉并保留日志和业务定位", (section) => {
    const context = {
      operationId: "run_example",
      projectId: "project_example",
      applicationId: "app_example",
      deploymentId: "dep_example",
      routeId: "route_example",
      domainId: "domain_example",
      serverId: "server_example",
      instanceId: "instance_example",
    };
    expect(
      gatewaySectionSearch(
        { ...context, tab: "instances", section: "gateway", drawer: "install" },
        section,
      ),
    ).toEqual({
      ...context,
      pluginId: "iquops-tinyslb",
      tab: "access",
      section,
      drawer: undefined,
    });
  });

  it("编辑跳转时允许同一上下文查看和关闭日志，切换页面或业务对象仍保护草稿", () => {
    const current = {
      pathname: "/plugins",
      search: { pluginId: "iquops-tinyslb", section: "redirects", domainId: "domain_example" },
    };
    const logs = { ...current, search: { ...current.search, operationId: "run_example" } };
    expect(isEntityEditorLogNavigation(current, logs)).toBe(true);
    expect(isEntityEditorLogNavigation(logs, current)).toBe(true);
    expect(isEntityEditorLogNavigation(current, { ...logs, pathname: "/domains" })).toBe(false);
    expect(
      isEntityEditorLogNavigation(current, {
        ...logs,
        search: { ...logs.search, domainId: "other_domain" },
      }),
    ).toBe(false);
    expect(
      isEntityEditorLogNavigation(current, {
        ...logs,
        search: { ...logs.search, section: "applications" },
      }),
    ).toBe(false);
  });

  it("将选中应用标题与描述区置于应用入口/域名跳转页签之上", () => {
    const client = new QueryClient();
    client.setQueryData(["servers"], { items: [] });
    client.setQueryData(["plugins", "instances"], { items: [] });
    client.setQueryData(["deployments", "project_1"], {
      items: [
        {
          id: "dep_default",
          deploymentId: "dep_default",
          applicationId: "app_1",
          projectId: "project_1",
          name: "default",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });
    client.setQueryData(["project-applications", "project_1"], {
      items: [
        {
          id: "app_1",
          projectId: "project_1",
          name: "demo-app",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });
    client.setQueryData(["deployment-workspace", "dep_default"], {
      project: {
        id: "project_1",
        name: "示例项目",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      applications: [
        {
          id: "dep_default",
          projectId: "project_1",
          name: "default",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
      servers: [],
      routes: [],
      applicationDeploymentConfigs: [],
    });
    client.setQueryData(["domains"], { items: [] });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <TinySLBWorkspace
              applicationId="app_1"
              deploymentId="dep_default"
              projectId="project_1"
              section="applications"
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    const headerIndex = html.indexOf("ops-plugin-application-context");
    const tabsIndex = html.indexOf('data-ops-guide-tab="applications"');
    const titleMatches = html.match(/class="ops-plugin-application-context"/g) ?? [];

    expect(headerIndex).toBeGreaterThan(-1);
    expect(tabsIndex).toBeGreaterThan(headerIndex);
    expect(titleMatches).toHaveLength(1);
    expect(html).toContain("<h2>default</h2>");
    expect(html).toContain("管理此应用各部署的访问入口与直连端口。");
    expect(html).toContain("ops-routes-panel__gateway-bar");
    expect(html).toContain("ops-routes-panel__gateway-copy");
    expect(html).toContain("ops-field-help-trigger");
    expect(html).toContain("ops-slb-binding__select");
    expect(html).not.toContain("绑定只保存入口配置，发布路由后才会更改远端转发。");
  });

  it("路由入口树在仅含根路径时不展示冗余的 / 副文本，仅在子路径时保留展示", () => {
    const deployment = {
      id: "dep_default",
      deploymentId: "dep_default",
      applicationId: "app_1",
      projectId: "project_1",
      name: "default",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const workspace = {
      project: { id: "project_1", name: "示例项目", createdAt: timestamp, updatedAt: timestamp },
      applications: [],
      servers: [],
      routes: [
        {
          id: "route_root",
          applicationId: "dep_default",
          domains: [{ name: "mail.example.invalid", tls: true }],
          rules: [{ path: "/", pathHandling: "prefix" }],
        },
        {
          id: "route_sub",
          applicationId: "dep_default",
          domains: [{ name: "api.example.invalid", tls: true }],
          rules: [{ path: "/v1", pathHandling: "prefix" }],
        },
      ],
      applicationDeploymentConfigs: [],
    } as unknown as Parameters<typeof pluginDeploymentEntries>[2];

    const entries = pluginDeploymentEntries("iquops-tinyslb", deployment, workspace, "未命名域名");
    expect(entries).toEqual([
      { id: "route_root", label: "mail.example.invalid", detail: "" },
      { id: "route_sub", label: "api.example.invalid", detail: "/v1" },
    ]);
  });
});
