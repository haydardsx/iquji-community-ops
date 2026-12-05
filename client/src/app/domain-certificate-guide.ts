import type { Certificate, Domain } from "@/contracts/types";
import { certificateCoversDomain } from "@/features/plugins/certificate-domains";
import { fetchJson } from "@/shared/api/client";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function domainCertificateGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  free();
  const domains = await fetchJson<{ items: Domain[] }>("secrets/domains");
  const domain = domains.items.find((item) => item.id === a.target);
  if (!domain) throw Error("AUTOMATION_OBJECT_DELETED");
  const current = domain.certificateId ?? "";
  const unchanged = current === (a.certificate ?? "");
  const certificate = a.certificate || current;
  if (certificate) {
    const certificates = await fetchJson<{ items: Certificate[] }>("secrets/certificates");
    const selected = certificates.items.find((item) => item.id === certificate);
    if (!selected || !certificateCoversDomain(selected, domain))
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  }
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-cert",
      tab: "certificates",
      domain: a.target,
      ...(certificate ? { target: certificate } : {}),
    },
    pages,
    free,
  );
  const control = () => {
    const root = certificate ? tagged("data-ops-guide-object", certificate) : undefined;
    if (certificate && !root) return null;
    const row = tagged("data-ops-guide-domain", a.target, root);
    if (!row || (certificate && row.getAttribute("data-ops-guide-current-certificate") !== current))
      return null;
    if (unchanged) return row;
    const button = tagged(
      "data-ops-guide-action",
      a.certificate ? "certificate.bind" : "certificate.unbind",
      row,
    );
    return button?.getAttribute("data-ops-guide-certificate") === certificate ? button : null;
  };
  await awaitUI(() => Boolean(control()));
  free(control()?.closest('[role="dialog"]'));
  return result(control(), unchanged ? "page" : "pluginOperation");
}
