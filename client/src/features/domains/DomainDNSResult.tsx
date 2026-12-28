import { IqujiBadge } from "@iquji-community/web-component";
import type { DomainDNSCheck } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { domainDnsStatus } from "./domain-dns-status";

export function DomainDNSResult({
  check,
  serverId,
  failed,
}: {
  check?: DomainDNSCheck;
  serverId: string;
  failed: boolean;
}) {
  const { t } = useI18n();
  const { state, label, records, extra } = domainDnsStatus(check, serverId, failed);
  if (state === "failed" || state === "checking")
    return <span className="ops-muted">{t(label)}</span>;
  const ok = state === "matched";
  return (
    <>
      <IqujiBadge tone={ok ? "success" : "warning"}>{t(label)}</IqujiBadge>
      {!ok && <DomainDNSWarning records={records} extra={extra} />}
    </>
  );
}

export function DomainDNSWarning({
  records,
  extra,
}: {
  records: readonly string[];
  extra: readonly string[];
}) {
  const { t } = useI18n();
  return (
    <div className="ops-domain-server-bindings__warning">
      {records.length
        ? t("domainServer.dnsHint", { address: records.join(" · ") })
        : t("domainServer.hostMissing")}
      {extra.length > 0 && <div>{t("domainServer.unexpected", { address: extra.join(", ") })}</div>}
    </div>
  );
}
