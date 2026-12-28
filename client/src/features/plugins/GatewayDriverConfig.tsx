import { IqujiRadio } from "@iquji-community/web-component";
import { useId } from "react";
import { useI18n } from "@/shared/i18n";
import { gatewayDriverOptions } from "./gateway-driver-options";
import "./gateway-driver-config.css";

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
    <fieldset
      className="ops-plugin-permissions ops-plugin-gateway-driver-config"
      data-ops-guide-field="plugin.gatewayDriver"
    >
      <legend>{t("pluginPurposeDetail.forwardingPlan")}</legend>
      <div className="ops-plugin-driver-options">
        {gatewayDriverOptions.map((option) => (
          <div
            key={option.id}
            className="ops-plugin-driver-option"
            data-disabled={!option.available || undefined}
            data-selected={selected === option.id || undefined}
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
            <span
              className="ops-plugin-driver-option__status"
              data-available={option.available || undefined}
            >
              {t(option.available ? "gatewayDriver.available" : "pluginPurposeDetail.notSupported")}
            </span>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
