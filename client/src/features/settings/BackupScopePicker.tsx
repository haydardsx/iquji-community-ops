import { IqujiButton, IqujiCheckbox } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import type { BackupScope } from "./api";
import { formatScopeLabel } from "./backup-maintenance-format";
import "./backup-scope-picker.css";

const scopeCaptions: Record<BackupScope, string> = {
  projects: "PROJECTS & APPS",
  servers: "SERVERS",
  domains_certificates: "DOMAINS & CERTS",
  secret_assets: "CREDENTIALS",
  frp_tunnels: "TUNNELS",
};

/** 导入仅允许选择本次归档实际包含的范围。 */
export function BackupScopePicker({
  title,
  scopes,
  selected,
  disabled,
  onChange,
}: {
  title: string;
  scopes: readonly BackupScope[];
  selected: BackupScope[];
  disabled: boolean;
  onChange: (next: BackupScope[]) => void;
}) {
  const { t } = useI18n();
  const allSelected = scopes.length > 0 && scopes.every((scope) => selected.includes(scope));
  return (
    <>
      <div className="ops-scope-heading">
        <h3>
          <span aria-hidden="true">01</span>
          {title}
          <small aria-live="polite">
            {selected.length} / {scopes.length}
          </small>
        </h3>
        <IqujiButton
          compact
          disabled={disabled || !scopes.length}
          onClick={() => onChange(allSelected ? [] : [...scopes])}
          variant="ghost"
        >
          {t(allSelected ? "backup.clearScopes" : "backup.selectAllScopes")}
        </IqujiButton>
      </div>
      <div className="ops-scope-picker">
        {scopes.map((scope) => (
          <IqujiCheckbox
            key={scope}
            checked={selected.includes(scope)}
            disabled={disabled}
            label={
              <>
                <span>{formatScopeLabel(scope, t)}</span>
                <small aria-hidden="true">{scopeCaptions[scope]}</small>
              </>
            }
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? [...selected, scope]
                  : selected.filter((item) => item !== scope),
              )
            }
          />
        ))}
      </div>
    </>
  );
}
