import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  previewCertificateHandover,
  requestCertificateHandover,
} from "@/features/plugins/certificate-handover-api";

const { transport } = vi.hoisted(() => ({ transport: vi.fn() }));
vi.mock("@iquji-community/web-network", () => ({ createIqujiHttpTransport: () => transport }));

import { fetchJson } from "./client";

beforeEach(() => {
  transport
    .mockReset()
    .mockImplementation(
      async () => new Response("{}", { headers: { "content-type": "application/json" } }),
    );
});

describe("操作请求幂等标识", () => {
  it("并发任务各自携带调用者的 key，不通过全局状态串用", async () => {
    await Promise.all([
      fetchJson("servers/server_one/docker/install", {
        method: "POST",
        body: {},
        requestKey: "request_one",
      }),
      fetchJson("servers/server_two/docker/install", {
        method: "POST",
        body: {},
        requestKey: "request_two",
      }),
    ]);
    expect(new Headers(transport.mock.calls[0][1].headers).get("Idempotency-Key")).toBe(
      "request_one",
    );
    expect(new Headers(transport.mock.calls[1][1].headers).get("Idempotency-Key")).toBe(
      "request_two",
    );
  });

  it("只读请求不会继承之前任务的 key", async () => {
    await fetchJson("operations/activity");
    expect(new Headers(transport.mock.calls[0][1].headers).has("Idempotency-Key")).toBe(false);
  });
});

describe("证书接管的预检与确认边界", () => {
  const snapshot = {
    serverId: "server_example",
    pluginInstanceId: "instance_example",
    revision: "revision_example",
    certificateIds: ["certificate_example"],
    certificates: [
      { id: "certificate_example", domains: ["example.com"], fingerprint: "sha256:example" },
    ],
    outageBudgetSeconds: 120,
    preservesFingerprints: true,
    requiresConfirmation: true,
  };
  const reply = (body: unknown) =>
    transport.mockResolvedValueOnce(new Response(JSON.stringify(body)));

  it("预检只读取明确服务器和实例，完整材料返回前不能进入确认", async () => {
    reply(snapshot);
    expect(await previewCertificateHandover(snapshot.serverId, snapshot.pluginInstanceId)).toEqual(
      snapshot,
    );
    expect(transport).toHaveBeenCalledOnce();
    const [path, options] = transport.mock.calls[0];
    expect(path).toBe(
      "/api/servers/server_example/certificate-handover?pluginInstanceId=instance_example",
    );
    expect(options.method).toBe("GET");
    expect(new Headers(options.headers).has("Idempotency-Key")).toBe(false);
  });

  it("拒绝错位服务器、实例及缺少实际指纹的预检材料", async () => {
    for (const invalid of [
      { ...snapshot, serverId: "other_server" },
      { ...snapshot, pluginInstanceId: "other_instance" },
      { ...snapshot, certificates: [{ ...snapshot.certificates[0], fingerprint: "" }] },
    ]) {
      reply(invalid);
      await expect(
        previewCertificateHandover(snapshot.serverId, snapshot.pluginInstanceId),
      ).rejects.toThrow();
    }
  });

  it("确认提交携带用户核对的修订和请求标识，返回原操作任务", async () => {
    const run = {
      id: "run_example",
      action: "handover_gateway_certificates",
      status: "pending_confirmation",
      targetKind: "server",
      targetId: snapshot.serverId,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    reply(run);
    const input = { pluginInstanceId: snapshot.pluginInstanceId, revision: snapshot.revision };
    expect(await requestCertificateHandover(snapshot.serverId, input, "request_example")).toEqual(
      run,
    );
    const [path, options] = transport.mock.calls[0];
    expect(path).toBe("/api/servers/server_example/certificate-handover");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual(input);
    expect(new Headers(options.headers).get("Idempotency-Key")).toBe("request_example");
  });
});
