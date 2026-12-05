import { IqujiEmptyState, IqujiInput, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchDomains } from "@/features/domains/api";
import { DomainTree } from "@/features/domains/DomainTree";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";

export function PluginDomainResources({
  selectedId,
  onSelect,
}: {
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  return (
    <ScopeMasterPanel
      title={t("certificateWorkspace.domainsTitle")}
      search={
        <IqujiInput
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("pluginWorkspace.searchResources")}
          aria-label={t("pluginWorkspace.searchResources")}
        />
      }
    >
      {domains.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {domains.error ? (
        <RequestErrorNotice
          title={t("pluginWorkspace.loadFailed")}
          message={errorMessage(domains.error, t)}
        />
      ) : null}
      {domains.data?.items.length === 0 ? <IqujiEmptyState title={t("common.noData")} /> : null}
      <DomainTree
        domains={domains.data?.items ?? []}
        selectedId={selectedId}
        onSelect={onSelect}
        query={query}
      />
    </ScopeMasterPanel>
  );
}
