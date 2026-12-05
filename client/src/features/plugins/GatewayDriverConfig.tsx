import { IqujiRadio } from "@iquji-community/web-component";
import { useId } from "react";
import { useI18n } from "@/shared/i18n";

/** 尚未实现的方案仅展示能力边界，不能进入安装或配置请求。 */
export function GatewayDriverConfig({
  config,
  onConfig,
}: {
  config: string;
  onConfig: (value: string) => void;
}) {
  const { t } = useI18n();
  const name = useId();
  let value: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(config);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) value = parsed;
  } catch {
    /* 无法解析时保留原草稿，选择可用方案后再写入合法配置。 */
  }
  const selected = typeof value.driver === "string" ? value.driver : "traefik";
  return (
    <fieldset className="ops-plugin-permissions" data-ops-guide-field="plugin.gatewayDriver">
      <legend>{t("pluginPurposeDetail.forwardingPlan")}</legend>
      <div className="ops-plugin-driver-options">
        {[
          { id: "traefik", label: "Traefik", available: true },
          { id: "nginx", label: "nginx", available: false },
          { id: "caddy", label: "Caddy", available: false },
          { id: "cloud-slb", label: "Cloud SLB", available: false },
        ].map((option) => (
          <div
            key={option.id}
            className="ops-plugin-driver-option"
            data-disabled={!option.available || undefined}
          >
            <IqujiRadio
              name={name}
              value={option.id}
              checked={selected === option.id}
              disabled={!option.available}
              label={option.label}
              onChange={() => {
                if (option.available)
                  onConfig(JSON.stringify({ ...value, driver: "traefik" }, null, 2));
              }}
            />
            <span className="ops-plugin-driver-option__status">
              {t(option.available ? "gatewayDriver.available" : "pluginPurposeDetail.notSupported")}
            </span>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
