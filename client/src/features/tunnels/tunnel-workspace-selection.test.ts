import { describe, expect, it } from "vitest";
import type { FrpTunnel, Server } from "@/contracts/types";
import { resolveTunnelWorkspaceSelection, tunnelsForServer } from "./tunnel-workspace-selection";

const timestamp = "2026-12-01T00:00:00Z";
const servers: Server[] = [
  {
    id: "server-1",
    name: "One",
    publicHost: "one.example.invalid",
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: "server-2",
    name: "Two",
    publicHost: "two.example.invalid",
    createdAt: timestamp,
    updatedAt: timestamp,
  },
];
const tunnels: FrpTunnel[] = [
  {
    id: "tunnel-1",
    name: "One",
    serverId: "server-1",
    frpsBindPort: 7000,
    mappings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: "tunnel-2",
    name: "Two",
    serverId: "server-2",
    frpsBindPort: 7000,
    mappings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: "tunnel-3",
    name: "Three",
    serverId: "server-2",
    frpsBindPort: 7000,
    mappings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  },
];

describe("内网穿透服务器工作区选择", () => {
  it("显式服务器优先，避免展示其他服务器的隧道", () => {
    expect(resolveTunnelWorkspaceSelection("server-1", "tunnel-2", servers, tunnels)).toEqual({
      serverId: "server-1",
      tunnel: null,
    });
  });

  it("隧道深链定位到所属服务器", () => {
    expect(resolveTunnelWorkspaceSelection(undefined, "tunnel-3", servers, tunnels)).toEqual({
      serverId: "server-2",
      tunnel: tunnels[2],
    });
  });

  it("未指定目标时选择首台服务器，空服务器列表保持未选", () => {
    expect(resolveTunnelWorkspaceSelection(undefined, undefined, servers, tunnels).serverId).toBe(
      "server-1",
    );
    expect(resolveTunnelWorkspaceSelection(undefined, undefined, [], []).serverId).toBeUndefined();
  });

  it("只在没有显式目标时选中当前服务器的首条隧道", () => {
    expect(resolveTunnelWorkspaceSelection("server-2", undefined, servers, tunnels).tunnel).toBe(
      tunnels[1],
    );
    expect(
      resolveTunnelWorkspaceSelection("server-2", "missing", servers, tunnels).tunnel,
    ).toBeNull();
    expect(resolveTunnelWorkspaceSelection("server-2", undefined, servers, []).tunnel).toBeNull();
  });

  it("只列出当前服务器的隧道", () => {
    expect(tunnelsForServer(tunnels, "server-2").map((tunnel) => tunnel.id)).toEqual([
      "tunnel-2",
      "tunnel-3",
    ]);
    expect(tunnelsForServer(tunnels, undefined)).toEqual([]);
  });
});
