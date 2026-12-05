import { DomainCertificatesSection } from "@/features/settings/DomainCertificatesSection";

export function DomainsPage() {
  return (
    <div className="ops-workbench-scroll" data-ops-tutorial="workspace.domains">
      <DomainCertificatesSection />
    </div>
  );
}
