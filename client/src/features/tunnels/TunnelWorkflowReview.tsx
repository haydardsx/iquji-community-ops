import {
  IqujiButton,
  IqujiCheckbox,
  IqujiDiagnosticBanner,
  IqujiTag,
} from "@iquji-community/web-component";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { serverTraefikPorts } from "./mappings";
import type { TunnelDraft, TunnelPreview } from "./types";
import { tunnelBlockReasonLabel } from "./utils";

export function TunnelWorkflowReview({
  draft,
  server,
  gateway,
  preview,
  needsFrps,
  onPrepare,
  editing,
  onEnvironment,
}: {
  draft: TunnelDraft;
  server?: Server;
  gateway?: Server;
  preview?: TunnelPreview;
  needsFrps: boolean;
  onPrepare: (value: boolean) => void;
  editing: boolean;
  onEnvironment: () => void;
}) {
  const { t } = useI18n();
  const metrics = server?.health?.metrics as ServerRuntimeMetrics | undefined;
  const blocked = preview?.process?.decision?.allowed === false;
  const gatewayPorts = serverTraefikPorts(gateway);
  return (
    <div className="ops-tunnel-review">
      <dl className="ops-tunnel-review__facts">
        <div>
          <dt>{t("tunnels.fieldTunnelName")}</dt>
          <dd>{draft.name}</dd>
        </div>
        <div>
          <dt>{t("tunnels.fieldServer")}</dt>
          <dd>{server?.name}</dd>
        </div>
        <div>
          <dt>{t("tunnels.runtimeDependency")}</dt>
          <dd>
            {t(
              metrics?.docker && metrics.swarm
                ? "tunnels.reuseContainer"
                : "sharedEnvironment.unknown",
            )}
          </dd>
        </div>
        {gateway ? (
          <div>
            <dt>{t("tunnels.gatewayServer")}</dt>
            <dd>{gateway.name}</dd>
          </div>
        ) : null}
        <div>
          <dt>{t("pluginWorkspace.frps")}</dt>
          <dd>{t(needsFrps ? "tunnels.prepareInstance" : "tunnels.reuseInstance")}</dd>
        </div>
      </dl>
      <IqujiButton compact variant="ghost" onClick={onEnvironment}>
        {t("sharedEnvironment.inspect")}
      </IqujiButton>
      <ul className="ops-tunnel-review__mappings">
        {draft.mappings.map((mapping) => {
          const secure = mapping.publicScheme === "https";
          const port = secure ? gatewayPorts.httpsPort : gatewayPorts.httpPort;
          const suffix = port === (secure ? 443 : 80) ? "" : `:${port}`;
          return (
            <li key={mapping.name}>
              <strong>{mapping.name}</strong>
              <span>
                {mapping.targetType === "http_probe"
                  ? t("tunnels.builtInProbeTarget")
                  : `${mapping.localHost}:${mapping.localPort}`}
              </span>
              <span>
                {mapping.publicDomain
                  ? `${mapping.publicScheme}://${mapping.publicDomain}${suffix}${mapping.publicPathPrefix}`
                  : `${server?.publicHost ?? ""}:${mapping.frpsProxyPort}`}
              </span>
            </li>
          );
        })}
      </ul>
      {needsFrps && !editing ? (
        <IqujiCheckbox
          checked={draft.prepareFrps === true}
          onChange={(event) => onPrepare(event.currentTarget.checked)}
          label={t("tunnels.confirmPrepare", { server: server?.name ?? "" })}
        />
      ) : null}
      {preview ? (
        <div className="ops-tunnel-preflight">
          <IqujiTag tone={blocked ? "danger" : "success"}>
            {t(blocked ? "tunnels.preflightFailed" : "tunnels.preflightPassed")}
          </IqujiTag>
          {blocked ? (
            <IqujiDiagnosticBanner
              tone="danger"
              title={t("tunnels.preflightFailed")}
              description={(preview.process?.decision?.blockers ?? [])
                .map(tunnelBlockReasonLabel)
                .join(" · ")}
            />
          ) : null}
          {preview.tunnelPreview?.prepareFrps ? (
            <p className="ops-muted">{t("tunnels.prepareInTask")}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
