export const bundledWorkspaces = [
  {
    id: "iquops-health",
    capability: "host-monitoring",
    kind: "monitoring",
    name: "pluginWorkspace.health",
    description: "pluginCatalog.healthDescription",
    tabs: ["monitoring"],
  },
  {
    id: "iquops-deploy",
    capability: "application-deployment",
    kind: "deployments",
    name: "pluginWorkspace.deploy",
    description: "pluginWorkspace.deployDescription",
    tabs: ["deployments"],
  },
  {
    id: "iquops-tinyslb",
    capability: "gateway",
    kind: "access",
    name: "pluginWorkspace.tinyslb",
    description: "pluginCatalog.gatewayDescription",
    tabs: ["access"],
  },
  {
    id: "iquops-cert",
    capability: "certificate-http01",
    kind: "certificates",
    name: "pluginWorkspace.cert",
    description: "pluginCatalog.certDescription",
    tabs: ["certificates", "accounts"],
  },
  {
    id: "iquops-frps",
    capability: "tunnel-server",
    kind: "tunnels",
    name: "pluginWorkspace.frps",
    description: "pluginCatalog.frpsDescription",
    tabs: ["tunnels"],
  },
] as const;

export type BundledWorkspaceKind = (typeof bundledWorkspaces)[number]["kind"];

export function bundledWorkspace(id: unknown) {
  return bundledWorkspaces.find((entry) => entry.id === id);
}

// 内置工作区按明确的插件标识定位，避免误选同能力的其他插件。
export function bundledWorkspaceId(kind: BundledWorkspaceKind) {
  const entries = bundledWorkspaces.filter((entry) => entry.kind === kind);
  if (entries.length !== 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return entries[0].id;
}

export function registeredTabs(id: string): readonly string[] {
  const entry = bundledWorkspace(id);
  if (!entry) return ["extension", "instances"];
  return [...entry.tabs, ...(entry.kind === "access" ? ["cluster"] : []), "instances"];
}
