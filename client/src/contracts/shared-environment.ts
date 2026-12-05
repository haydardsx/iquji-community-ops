export type SharedEnvironmentUser = {
  kind: "plugin" | "application" | "tunnel" | "gateway";
  id: string;
  name: string;
  pluginId?: string;
  instanceId?: string;
  serverId: string;
  resourceId: string;
};

export type SharedEnvironmentResource = {
  id: string;
  capability: "container.runtime" | "container.orchestration";
  name: string;
  manager: "host";
  scope: "server" | "cluster";
  status: "ready" | "missing" | "unavailable" | "unknown";
  version?: string;
  ownership: "observed" | "managed";
  clusterId?: string;
  role?: string;
  members: Array<{ serverId: string; name: string; role: string }>;
  users: SharedEnvironmentUser[];
  maintenance: {
    canRemove: boolean;
    reasonCodes: string[];
    affectedServerIds: string[];
  };
};

export type SharedEnvironment = {
  serverId: string;
  checkedAt?: string;
  resources: SharedEnvironmentResource[];
};
