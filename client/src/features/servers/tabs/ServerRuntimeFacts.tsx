import type { Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { type IqujiIconName, OpsIcon } from "@/shared/ui/ops-icon";
import { sshEndpoint } from "../ssh-command";

function ServerFact({
  icon,
  label,
  badge,
  value,
  detail,
  mono,
}: {
  icon: IqujiIconName;
  label: string;
  badge?: string;
  value: string;
  detail?: string;
  mono?: boolean;
}) {
  return (
    <article className="ops-server-fact">
      <div className="ops-server-fact__head">
        <span className="ops-server-fact__label">
          <OpsIcon decorative name={icon} size={15} strokeWidth={1.6} />
          {label}
        </span>
        {badge ? <span className="ops-server-fact__badge">{badge}</span> : null}
      </div>
      <div className="ops-server-fact__body">
        <strong data-mono={mono || undefined}>{value}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
    </article>
  );
}

export function ServerRuntimeFacts({ server }: { server: Server }) {
  const { t } = useI18n();
  const profile = server.platformProfile ?? {};
  const { host, user, port } = sshEndpoint(server);

  const osId = typeof profile.osId === "string" ? profile.osId : "";
  const osVersion = typeof profile.osVersion === "string" ? profile.osVersion : "";
  const architecture = typeof profile.architecture === "string" ? profile.architecture : "";
  const packageManager = typeof profile.packageManager === "string" ? profile.packageManager : "";
  const serviceManager = typeof profile.serviceManager === "string" ? profile.serviceManager : "";
  const osText = [osId === "centos" ? "CentOS" : osId, osVersion].filter(Boolean).join(" ");
  const packageMgr = [packageManager, serviceManager].filter(Boolean).join(" / ");

  return (
    <section className="ops-server-facts" aria-label={t("servers.specsTitle")}>
      <ServerFact
        icon="monitor"
        label={t("servers.os")}
        badge={architecture}
        value={osText || t("servers.notProbed")}
      />
      <ServerFact
        icon="terminal"
        label={t("servers.packageManager")}
        badge={serviceManager.toUpperCase()}
        value={packageMgr || t("servers.notProbed")}
        mono
      />
      <ServerFact
        icon="globe"
        label={t("servers.sshEndpoint")}
        badge={`PORT ${port}`}
        value={host}
        detail={user}
        mono
      />
    </section>
  );
}
