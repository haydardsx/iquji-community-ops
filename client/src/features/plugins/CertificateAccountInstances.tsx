import { IqujiButton } from "@iquji-community/web-component";
import { useNavigate } from "@tanstack/react-router";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { CertificateServerLabel } from "./CertificateServerLabel";
import { pluginInstancePresentation } from "./plugin-instance-presentation";

/** 按实例显示所属服务器，并定位到该实例的证书。 */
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
      {instances.map((instance) => {
        const server = servers.find((item) => item.id === instance.serverId);
        const status = pluginInstancePresentation(instance);
        const details = [server?.publicHost, instance.version && `v${instance.version}`].filter(
          Boolean,
        );
        return (
          <li key={instance.id}>
            <div className="ops-certificate-account-server">
              <span>
                <OpsIcon decorative name="server" size={16} />
              </span>
              <div>
                <strong>
                  <CertificateServerLabel servers={servers} id={instance.serverId} />
                </strong>
                {details.length > 0 && <small>{details.join(" · ")}</small>}
              </div>
            </div>
            <div className="ops-certificate-account-links">
              <span className="ops-certificate-account-state" data-tone={status.tone}>
                {t(status.label)}
              </span>
              <IqujiButton
                compact
                variant="text"
                iconEnd={<OpsIcon decorative name="arrow-right" size={14} />}
                onClick={() =>
                  void navigate({
                    to: "/plugins",
                    search: {
                      pluginId: "iquops-cert",
                      instanceId: instance.id,
                      serverId: instance.serverId,
                      tab: "certificates",
                    },
                  })
                }
              >
                {t("certificateWorkspace.viewCertificates")}
              </IqujiButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
