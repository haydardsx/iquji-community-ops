import type { SecretAsset, Server } from "@/contracts/types";
import { SharedEnvironmentPanel } from "@/features/servers/SharedEnvironmentPanel";
import { useI18n } from "@/shared/i18n";
import { ServerCredentialsSection } from "./ServerCredentialsSection";
import { ServerRuntimeFacts } from "./ServerRuntimeFacts";
import "./ServerOverviewTab.css";

export function ServerOverviewTab({
  secrets,
  server,
  onChanged,
}: {
  server: Server;
  secrets: SecretAsset[];
  onChanged: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="ops-server-dashboard">
      <ServerRuntimeFacts server={server} />
      <ServerCredentialsSection onChanged={onChanged} secrets={secrets} server={server} />
      <SharedEnvironmentPanel
        serverId={server.id}
        heading={
          <h2>
            <span aria-hidden="true">03</span>
            {t("environmentOverview.title")}
          </h2>
        }
      />
    </div>
  );
}
