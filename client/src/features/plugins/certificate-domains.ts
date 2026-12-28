import type { Certificate, Domain } from "@/contracts/types";

export function certificateCoversDomain(certificate: Certificate, domain: Domain) {
  if (domain.certificateId === certificate.id) return true;
  return (
    certificate.domains?.some(
      (name) =>
        name === domain.name ||
        (name.startsWith("*.") &&
          domain.name.endsWith(name.slice(1)) &&
          domain.name.split(".").length === name.split(".").length),
    ) ?? false
  );
}

/** 每个域名只显示一次。多张证书同时覆盖同一域名时，已绑定的证书排在最前。 */
export function certificateDomainRows(
  domains: Domain[],
  certificates: Certificate[],
  scoped: Certificate[],
  search: string,
  owner: string,
) {
  const allowed = new Set(scoped.map((entry) => entry.id));
  const query = search.trim().toLowerCase();
  return domains.flatMap((domain) => {
    const matches = certificates.filter((entry) => certificateCoversDomain(entry, domain));
    const bound = matches.find((entry) => entry.id === domain.certificateId);
    const primary = bound ?? matches[0];
    const matchesDomain = domain.name.toLowerCase().includes(query);
    const visible = matches.filter(
      (entry) =>
        allowed.has(entry.id) &&
        (owner === "all" || entry.signingPluginInstanceId === owner) &&
        (matchesDomain || entry.name.toLowerCase().includes(query)),
    );
    if (!visible.length && (owner !== "all" || !matchesDomain)) return [];
    if (bound && visible.includes(bound)) {
      visible.splice(visible.indexOf(bound), 1);
      visible.unshift(bound);
    }
    // 深链限定证书详情范围，其他关联域名仍须显示真实签发状态。
    return [{ domain, visible, primary }];
  });
}
