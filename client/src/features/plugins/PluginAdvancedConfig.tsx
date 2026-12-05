import { IqujiButton } from "@iquji-community/web-component";
import { IqujiTextEditor } from "@iquji-community/web-editor/text";
import { useState } from "react";
import { useI18n } from "@/shared/i18n";

export function PluginAdvancedConfig({
  config,
  bindings,
  onConfig,
  onBindings,
}: {
  config: string;
  bindings: string;
  onConfig: (value: string) => void;
  onBindings: (value: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const labels = {
    edit: t("operations.editorEdit"),
    preview: t("operations.editorPreview"),
    format: t("operations.editorFormat"),
    invalid: t("operations.editorInvalid"),
  };
  return (
    <div className="ops-stack">
      <IqujiButton variant="secondary" onClick={() => setOpen(!open)} aria-expanded={open}>
        {t("pluginRuntime.advanced")}
      </IqujiButton>
      {open ? (
        <>
          <div data-ops-guide-field="plugin.config">
            <IqujiTextEditor
              ariaLabel={t("plugins.config")}
              labels={labels}
              preset="json"
              value={config}
              onChange={onConfig}
            />
          </div>
          <div data-ops-guide-field="plugin.hostBindings">
            <IqujiTextEditor
              ariaLabel={t("plugins.hostBindings")}
              labels={labels}
              preset="json"
              value={bindings}
              onChange={onBindings}
            />
          </div>
          <p className="ops-muted">{t("plugins.hostBindingsHint")}</p>
        </>
      ) : null}
    </div>
  );
}
