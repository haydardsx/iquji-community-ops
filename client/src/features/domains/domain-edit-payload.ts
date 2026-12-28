import type { DomainInput } from "./api";

type DomainEditFields = Pick<Required<DomainInput>, "name" | "parentDomainId" | "serverIds">;

export function sameDomainServerIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((id) => right.includes(id));
}

export function domainUpdateInput(current: DomainEditFields, original: DomainEditFields) {
  const serversChanged = !sameDomainServerIds(current.serverIds, original.serverIds);
  const detailsChanged =
    current.name !== original.name || current.parentDomainId !== original.parentDomainId;

  if (serversChanged && !detailsChanged) return { serverIds: current.serverIds };
  return {
    name: current.name,
    parentDomainId: current.parentDomainId,
    ...(serversChanged ? { serverIds: current.serverIds } : {}),
  };
}
