import type { ApplicationDeploymentConfig, DeploymentService } from "@/contracts/types";

export function serviceServerIds(services: DeploymentService[] = []) {
  return [...new Set(services.map((service) => service.serverId).filter(Boolean))];
}

export function serviceReferences(
  config: ApplicationDeploymentConfig,
  removed: DeploymentService[],
) {
  const slots = new Set(removed.map((s) => s.slotKey));
  return [...(config.environmentVariables ?? []), ...(config.outputVariables ?? [])]
    .filter((v) => v.serviceSlotKey && slots.has(v.serviceSlotKey))
    .map((v) => v.key);
}

export function addService(services: DeploymentService[], serverId: string, deploymentId: string) {
  const names = new Set(services.map((service) => service.serviceName.trim()));
  const prefix = deploymentId.replace(/[^a-zA-Z0-9]/g, "").slice(-6);
  let index = 1;
  let serviceName: string;
  do {
    serviceName = `app-${prefix}-${String(index++).padStart(2, "0")}`;
  } while (names.has(serviceName));
  return [...services, { slotKey: `svc-${crypto.randomUUID()}`, serviceName, serverId }];
}

export function selectServers(
  services: DeploymentService[],
  ids: string[],
  deploymentId: string,
  multiple: boolean,
) {
  if (!multiple && ids.length === 1 && services.length) {
    return services.map((service) => ({ ...service, serverId: ids[0] }));
  }
  // 重新选择集群时，待分配的服务随用户选中的首台服务器保留。
  let next = services
    .filter((service) => !service.serverId || ids.includes(service.serverId))
    .map((service) =>
      !service.serverId && ids.length ? { ...service, serverId: ids[0] } : service,
    );
  for (const id of ids)
    if (!next.some((s) => s.serverId === id)) next = addService(next, id, deploymentId);
  return next;
}

export function serviceNameErrors(services: DeploymentService[]) {
  const errors = new Map<
    string,
    "common.required" | "deploymentConfig.nameFormat" | "deploymentConfig.nameDuplicate"
  >();
  const names = new Map<string, string>();
  for (const { slotKey, serviceName } of services) {
    const name = serviceName.trim();
    const previous = names.get(name);
    if (!name) errors.set(slotKey, "common.required");
    else if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name))
      errors.set(slotKey, "deploymentConfig.nameFormat");
    else if (previous) {
      errors.set(previous, "deploymentConfig.nameDuplicate");
      errors.set(slotKey, "deploymentConfig.nameDuplicate");
    } else names.set(name, slotKey);
  }
  return errors;
}
