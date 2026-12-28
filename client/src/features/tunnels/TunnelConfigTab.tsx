import { IqujiButton } from "@iquji-community/web-component";
import { IqujiTextEditor } from "@iquji-community/web-editor/text";
import { useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import type { FrpTunnelDetail } from "./types";
import { copyToClipboard, FRPC_RUN_COMMAND, generateFrpcConfig } from "./utils";

export function TunnelConfigTab({
  httpPort,
  httpsPort,
  serverHost,
  tunnel,
}: {
  tunnel: FrpTunnelDetail;
  serverHost: string;
  httpPort: number;
  httpsPort: number;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<"config" | "command" | null>(null);
  const config = generateFrpcConfig(tunnel, { httpPort, httpsPort, serverHost });

  const copy = async (value: string, kind: "config" | "command") => {
    if (!(await copyToClipboard(value))) return;
    setCopied(kind);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="ops-tunnel-config">
      <section className="ops-tunnel-panel">
        <header className="ops-tunnel-panel__head">
          <div>
            <h2>{t("tunnels.configRefTitle")}</h2>
            <p className="ops-tunnel-config-note">{t("tunnels.configRefDesc")}</p>
          </div>
          <IqujiButton compact onClick={() => void copy(config, "config")} variant="secondary">
            <IqujiIcon decorative name={copied === "config" ? "check" : "copy"} size={13} />
            {copied === "config" ? t("tunnels.copiedConfig") : t("tunnels.copyConfig")}
          </IqujiButton>
        </header>
        <div className="ops-tunnel-config-editor">
          <IqujiTextEditor
            ariaLabel={t("tunnels.configEditorAria")}
            labels={{
              edit: t("tunnels.editorEdit"),
              format: t("tunnels.editorFormat"),
              invalid: t("tunnels.editorInvalid"),
              preview: t("tunnels.editorPreview"),
            }}
            onChange={() => undefined}
            preset="toml"
            readOnly
            value={config}
          />
        </div>
      </section>
      <div className="ops-tunnel-config__command">
        <span>{t("tunnels.localStartCmd")}</span>
        <code>{FRPC_RUN_COMMAND}</code>
        <IqujiButton compact onClick={() => void copy(FRPC_RUN_COMMAND, "command")} variant="ghost">
          <IqujiIcon decorative name={copied === "command" ? "check" : "copy"} size={13} />
          {copied === "command" ? t("tunnels.copied") : t("tunnels.copyCmd")}
        </IqujiButton>
      </div>
      <p className="ops-tunnel-config-note">{t("tunnels.manualDebugNotice")}</p>
    </div>
  );
}
