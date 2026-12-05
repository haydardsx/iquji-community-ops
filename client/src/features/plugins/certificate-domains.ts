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
