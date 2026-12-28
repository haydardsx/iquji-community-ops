import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { ServerInstanceCard } from "./ServerInstanceCard";

export function CertificateInstanceBar({
  server,
  instance,
}: {
  server: Server;
  instance?: PluginInstance;
}) {
  const metrics = server.health?.metrics as ServerRuntimeMetrics | undefined;
  return (
    <ServerInstanceCard
      kind="certificate"
      server={server}
      instance={instance}
      docker={metrics?.docker}
    />
  );
}
