import { IqujiCheckbox } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";

/** 应用模板组合部署能力；实例配置不再重复提供该能力选择。 */
export function DeploymentPluginConfig({
  config,
  onConfig,
}: {
  config: string;
  onConfig: (value: string) => void;
}) {
  const { t } = useI18n();
  let value: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(config);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) value = parsed;
  } catch {
    /* 旧配置不可读时只写入用户明确选择的能力。 */
  }
  return (
    <IqujiCheckbox
      label={t("pluginPurpose.jenkinsBuild")}
      checked={value.role === "build"}
      data-ops-guide-field="plugin.deploymentRole"
      onChange={(event) =>
        onConfig(
          JSON.stringify({ ...value, role: event.target.checked ? "build" : "runtime" }, null, 2),
        )
      }
    />
  );
}
