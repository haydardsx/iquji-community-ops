import type { SharedEnvironment } from "@/contracts/shared-environment";
import { fetchJson } from "@/shared/api/client";

export const sharedEnvironmentKey = (serverId: string) => ["shared-environment", serverId] as const;

export function fetchSharedEnvironment(serverId: string) {
  return fetchJson<SharedEnvironment>(`servers/${encodeURIComponent(serverId)}/shared-environment`);
}
