import type { Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { RecordSnippet } from "@/shared/ui/record-snippet";

/** 证书关联的服务器可能已移除，缺少名称时仍可复制原始标识。 */
export function CertificateServerLabel({ servers, id }: { servers: Server[]; id: string }) {
  const { t } = useI18n();
  return (
    servers.find((server) => server.id === id)?.name ?? (
      <RecordSnippet inline value={id} label={t("servers.title")} />
    )
  );
}
