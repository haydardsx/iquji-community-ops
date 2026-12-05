import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Domain, Server } from "@/contracts/types";
import { fetchDomains } from "@/features/domains/api";
import { DomainRedirectDrawer } from "@/features/domains/DomainRedirectDrawer";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionPanel } from "@/shared/ui/section-panel";

export function TinySLBRedirects({
  gateways,
  domainId,
}: {
  gateways: Server[];
  domainId?: string;
}) {
  const { t } = useI18n();
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const [selected, setSelected] = useState<Domain | null>(null);
  const items = domains.data?.items ?? [];
  const locatedRow = useRef<HTMLDivElement>(null);
  const locatedDomain = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!domainId) locatedDomain.current = undefined;
    if (!domains.data || !locatedRow.current || locatedDomain.current === domainId) return;
    locatedDomain.current = domainId;
    locatedRow.current.scrollIntoView({ block: "nearest" });
  }, [domainId, domains.data]);
  return (
    <SectionPanel icon="globe" title={t("slb.redirects")}>
      {domains.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {domains.error ? (
        <RequestErrorNotice title={t("slb.loadFailed")} message={errorMessage(domains.error, t)} />
      ) : null}
      <div className="ops-slb-rows">
        {items.map((domain) => (
          <div
            className="ops-slb-row"
            key={domain.id}
            ref={domain.id === domainId ? locatedRow : undefined}
            data-selected={domain.id === domainId || undefined}
            data-ops-guide-domain={domain.id}
          >
            <div className="ops-slb-row__copy">
              <strong>{domain.name}</strong>
              <small>
                {domain.redirect
                  ? `${domain.redirect.scheme}://${items.find((item) => item.id === domain.redirect?.targetDomainId)?.name ?? "—"}`
                  : t("slb.noRedirect")}
              </small>
            </div>
            <div className="ops-row">
              {domain.redirectRuntime?.status ? (
                <IqujiBadge
                  tone={
                    domain.redirectRuntime.status === "active"
                      ? "success"
                      : domain.redirectRuntime.status === "failed"
                        ? "danger"
                        : "neutral"
                  }
                >
                  {t(`state.${domain.redirectRuntime.status}`)}
                </IqujiBadge>
              ) : null}
              <IqujiButton compact variant="secondary" onClick={() => setSelected(domain)}>
                {t("slb.configureRedirect")}
              </IqujiButton>
            </div>
          </div>
        ))}
      </div>
      {!domains.isPending && !items.length ? (
        <IqujiEmptyState title={t("slb.noDomains")} body={t("slb.noDomainsHint")} />
      ) : null}
      {selected ? (
        <DomainRedirectDrawer
          source={items.find((item) => item.id === selected.id) ?? selected}
          domains={items}
          servers={gateways}
          onClose={() => setSelected(null)}
          onSaved={() => domains.refetch()}
        />
      ) : null}
    </SectionPanel>
  );
}
