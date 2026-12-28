import { IqujiButton, IqujiSelect } from "@iquji-community/web-component";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { HomeResource } from "@/contracts/plugins";
import { ResourceUsage } from "@/features/monitoring/components/ResourceUsage";
import { formatBytes } from "@/features/monitoring/monitoring-utils";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";

function resourceKey(sample: HomeResource) {
  return sample.instanceId ? `instance:${sample.instanceId}` : `server:${sample.serverId}`;
}

function current(sample: HomeResource) {
  return sample.sampleStatus === "fresh" && sample.agentStatus === "online";
}

function bytes(value?: number) {
  if (value === undefined || !Number.isFinite(value) || value < 0) return "—";
  return value === 0 ? "0 B" : formatBytes(value);
}

export function HomeResources({
  servers,
  pluginId,
}: {
  servers: HomeResource[];
  pluginId?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [selection, setSelection] = useState<string | null>(null);
  const sample =
    servers.find((server) => resourceKey(server) === selection) ??
    servers.find(current) ??
    servers[0];
  if (!sample) return null;
  const fresh = current(sample);
  const values = fresh ? sample : undefined;
  return (
    <>
      <div className="ops-home-resources__header">
        {servers.length > 1 ? (
          <IqujiSelect<string>
            compact
            aria-label={t("healthWorkspace.selectServer")}
            value={resourceKey(sample)}
            options={servers.map((server) => ({
              value: resourceKey(server),
              label:
                server.instanceId &&
                servers.some((other) => other !== server && other.serverName === server.serverName)
                  ? `${server.serverName} · ${server.instanceId}`
                  : server.serverName,
            }))}
            onValueChange={setSelection}
          />
        ) : (
          <span>{sample.serverName}</span>
        )}
        {!fresh ? (
          <span className="ops-muted">
            {t(
              sample.sampleStatus === "stale"
                ? "monitoring.resourceSampleStale"
                : "monitoring.resourceNotSampled",
            )}
          </span>
        ) : null}
        <IqujiButton
          compact
          disabled={!pluginId}
          variant="ghost"
          iconEnd={<OpsIcon decorative name="arrow-right" size={14} />}
          onClick={() =>
            navigate({
              to: "/plugins",
              search: { pluginId, serverId: sample.serverId, instanceId: sample.instanceId },
            })
          }
        >
          {t("home.viewAll")}
        </IqujiButton>
      </div>
      <div className="ops-home-resources">
        <section>
          <h3>{t("healthWorkspace.resources")}</h3>
          <ResourceUsage label="CPU" value={values?.cpuPercent} />
          <ResourceUsage label={t("monitoring.memoryLabel")} value={values?.memoryPercent} />
          <ResourceUsage label={t("monitoring.diskLabel")} value={values?.diskPercent} />
        </section>
        <section>
          <h3>{t("healthWorkspace.network")}</h3>
          <dl>
            <div>
              <dt>{t("healthWorkspace.networkReceived")}</dt>
              <dd>{bytes(values?.networkReceivedBytes)}</dd>
            </div>
            <div>
              <dt>{t("healthWorkspace.networkSent")}</dt>
              <dd>{bytes(values?.networkSentBytes)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </>
  );
}
