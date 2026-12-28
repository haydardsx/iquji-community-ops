import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useState } from "react";
import type { FrpTunnel } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { getTunnelStatusMeta } from "./utils";

export function TunnelGrid({
  tunnels,
  selectedId,
  loading,
  loaded,
  canCreate,
  occupied,
  onCreate,
  onSelect,
}: {
  tunnels: FrpTunnel[];
  selectedId?: string;
  loading: boolean;
  loaded: boolean;
  canCreate: boolean;
  occupied: boolean;
  onCreate: () => void;
  onSelect: (tunnel: FrpTunnel) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const keyword = search.trim().toLowerCase();
  const filtered = tunnels.filter(
    (tunnel) =>
      !keyword ||
      [tunnel.name, tunnel.frpsBindPort, JSON.stringify(tunnel.mappings)]
        .join(" ")
        .toLowerCase()
        .includes(keyword),
  );
  return (
    <section className="ops-tunnel-server-list" aria-label={t("tunnels.serverTunnels")}>
      <header className="ops-tunnel-server-list__header">
        <h2>
          {t("tunnels.serverTunnels")} <span>{tunnels.length}</span>
        </h2>
        <div className="ops-tunnel-server-list__actions">
          {(tunnels.length > 0 || search) && (
            <div className="ops-tunnel-search">
              <OpsIcon decorative name="search" size={13} />
              <IqujiInput
                type="search"
                aria-label={t("tunnels.searchPlaceholder")}
                onChange={(event) => setSearch(event.currentTarget.value)}
                placeholder={t("tunnels.searchPlaceholder")}
                value={search}
              />
            </div>
          )}
          <IqujiButton
            compact
            iconStart={<OpsIcon decorative name="plus" size={13} />}
            variant="primary"
            disabled={!canCreate}
            title={occupied ? t("tunnels.serverPluginInUse") : undefined}
            data-ops-guide-open="tunnel.create"
            data-ops-tutorial="workspace.tunnels"
            onClick={onCreate}
          >
            {t("tunnels.newTunnel")}
          </IqujiButton>
        </div>
      </header>
      {loading ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {loaded && filtered.length === 0 ? (
        <IqujiEmptyState title={keyword ? t("common.noData") : t("tunnels.serverEmptyTitle")} />
      ) : null}
      {filtered.length > 0 ? (
        <div className="ops-tunnel-grid">
          {filtered.map((tunnel) => {
            const meta = getTunnelStatusMeta(tunnel.status, t);
            const port = t("tunnels.metaFrpsPort", { port: tunnel.frpsBindPort });
            return (
              <div className="ops-tunnel-choice" key={tunnel.id}>
                <IqujiButton
                  className="ops-tunnel-choice__button"
                  aria-current={tunnel.id === selectedId ? "true" : undefined}
                  title={`${tunnel.name} · ${port}`}
                  onClick={() => onSelect(tunnel)}
                  variant="ghost"
                >
                  <span className="ops-tunnel-choice__icon">
                    <OpsIcon decorative name="network" size={13} />
                  </span>
                  <span className="ops-tunnel-choice__copy">
                    <strong>{tunnel.name}</strong>
                    <span>{t("tunnels.mappingsCount", { count: tunnel.mappings.length })}</span>
                  </span>
                  <IqujiBadge className="ops-tunnel-status" tone={meta.tone}>
                    {meta.label}
                  </IqujiBadge>
                </IqujiButton>
                <OperationActivityDot scope={{ tunnelId: tunnel.id }} interactive />
              </div>
            );
          })}
        </div>
      ) : null}
      {!selectedId && filtered.length > 0 && !keyword ? (
        <IqujiEmptyState
          body={t("tunnels.emptySelectionBody")}
          title={t("tunnels.emptySelectionTitle")}
        />
      ) : null}
    </section>
  );
}
