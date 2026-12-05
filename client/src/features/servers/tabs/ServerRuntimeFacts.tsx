import { IqujiBadge } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import type { Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { SurfacePanel } from "@/shared/ui/surface-panel";

export function ServerRuntimeFacts({ server }: { server: Server }) {
  const { t } = useI18n();
  const profile = (server.platformProfile ?? {}) as Record<string, unknown>;

  const osId = typeof profile.osId === "string" ? profile.osId : "";
  const osVersion = typeof profile.osVersion === "string" ? profile.osVersion : "";
  const architecture = typeof profile.architecture === "string" ? profile.architecture : "";
  const packageManager = typeof profile.packageManager === "string" ? profile.packageManager : "";
  const serviceManager = typeof profile.serviceManager === "string" ? profile.serviceManager : "";
  const osText = [osId, osVersion].filter(Boolean).join(" ");
  const packageMgr = [packageManager, serviceManager].filter(Boolean).join(" / ");

  return (
    <SurfacePanel title={t("servers.specsTitle")}>
      <div className="ops-spec-section">
        <div className="ops-spec-compact-grid">
          {/* 操作系统 */}
          <div className="ops-spec-compact-item">
            <span className="ops-spec-compact-item__key">
              <IqujiIcon decorative name="server" size={13} />
              {t("servers.os")}
            </span>
            <span className="ops-spec-compact-item__val">
              {osText || t("servers.notProbed")}
              {architecture ? <IqujiBadge tone="neutral">{architecture}</IqujiBadge> : null}
            </span>
          </div>

          {/* 包与服务管理 */}
          <div className="ops-spec-compact-item">
            <span className="ops-spec-compact-item__key">
              <IqujiIcon decorative name="terminal" size={13} />
              {t("servers.packageManager")}
            </span>
            <span className="ops-spec-compact-item__val">
              {packageMgr || t("servers.notProbed")}
            </span>
          </div>
        </div>
      </div>
    </SurfacePanel>
  );
}
