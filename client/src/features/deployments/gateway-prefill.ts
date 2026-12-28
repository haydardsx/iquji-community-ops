import type { ApplicationRuntime } from "@/contracts/types";

/** 只使用本次运行探测已确认的 HTTP 发布地址，避免把容器内部端口传给网关。 */
export function verifiedGatewayTargets(runtime?: ApplicationRuntime, serviceSlotKey?: string) {
  if (runtime?.availability !== "available" || runtime.status !== "running") return [];
  return runtime.services.flatMap((service) =>
    service.runningReplicas <= 0 || (serviceSlotKey && service.serviceSlotKey !== serviceSlotKey)
      ? []
      : (service.ports ?? []).flatMap((port, index) => {
          const address = port.publishedHost?.trim();
          const published = port.publishedPort;
          if (
            port.protocol !== "http" ||
            !port.publishedVerified ||
            !address ||
            !published ||
            !Number.isInteger(published) ||
            published < 1 ||
            published > 65535
          )
            return [];
          return [
            {
              id: `${service.serviceSlotKey}-${index}`,
              name: [service.serviceName, port.name].filter(Boolean).join(" · "),
              protocol: "http" as const,
              address,
              port: published,
              weight: 1,
            },
          ];
        }),
  );
}
