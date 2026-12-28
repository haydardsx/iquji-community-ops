import type { OperationRun } from "@/contracts/types";
import { fetchJson } from "@/shared/api/client";
export type TemplateInstallInput = {
  applicationId: string;
  name: string;
  roles: Record<string, string>;
  runtimeServerIds: string[];
  slotServers: Record<string, string>;
  secretBindings: Record<string, string>;
  pluginBindings: Record<string, unknown>[];
  revision?: string;
  resumeOperationId?: string;
};
export type TemplateInstallPreview = {
  revision: string;
  plan: {
    name: string;
    servers: { id: string; name: string }[];
    plugins: {
      pluginId: string;
      serverId: string;
      status: string;
      packageSnapshot: { id: string };
      action?: string;
      permissions: string[] | null;
    }[];
  };
};
const endpoint = (id: string) => `projects/application-templates/${encodeURIComponent(id)}/install`;
export const previewTemplateInstall = (id: string, input: TemplateInstallInput) =>
  fetchJson<TemplateInstallPreview>(`${endpoint(id)}/preview`, { method: "POST", body: input });
export const installTemplate = (id: string, input: TemplateInstallInput, requestKey: string) =>
  fetchJson<OperationRun>(endpoint(id), { method: "POST", body: input, requestKey });
