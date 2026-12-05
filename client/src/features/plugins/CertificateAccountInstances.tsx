import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useNavigate } from "@tanstack/react-router";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import "./certificate-account-details.css";

/** 服务器是账户使用位置，行内只显示实例状态与通往关联证书的入口。 */
export function CertificateAccountInstances({
  instances,
  servers,
}: {
  instances: PluginInstance[];
  servers: Server[];
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <ul className="ops-certificate-account-instances">
      {instances.map((instance) => (
        <li key={instance.id}>
          <IqujiIcon decorative name="server" size={18} />
          <strong>
            {servers.find((server) => server.id === instance.serverId)?.name ?? instance.serverId}
          </strong>
          <IqujiBadge
            tone={
              instance.status === "running"
                ? "success"
                : instance.status === "failed"
                  ? "danger"
                  : "neutral"
            }
          >
            {t(`plugins.status.${instance.status}`)}
          </IqujiBadge>
          <IqujiButton
            compact
            variant="ghost"
            iconEnd={<IqujiIcon decorative name="arrow-right" size={14} />}
            onClick={() =>
              void navigate({
                to: "/plugins",
                search: { pluginId: "iquops-cert", instanceId: instance.id, tab: "certificates" },
              })
            }
          >
            {t("certificateWorkspace.viewCertificates")}
          </IqujiButton>
        </li>
      ))}
    </ul>
  );
}
