import { IqujiField, IqujiIconButton, IqujiInput } from "@iquji-community/web-component";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";

export function MaintenancePhrase({
  phrase,
  input,
  disabled,
  onChange,
}: {
  phrase: string;
  input: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<"copied" | "copyFailed">();
  const matched = Boolean(phrase) && input === phrase;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(undefined), 1500);
    return () => clearTimeout(timeout);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(phrase);
      setCopied("copied");
    } catch {
      setCopied("copyFailed");
    }
  }

  return (
    <div className="ops-maintenance-confirm" data-matched={matched || undefined}>
      <IqujiField
        id="ops-maintenance-confirm-phrase"
        label={t("maintenance.phraseLabel")}
        required
        error={input && !matched ? t("maintenance.phraseMismatch") : undefined}
        description={
          <div className="ops-maintenance-phrase">
            <span aria-live="polite">
              {copied ? t(`common.${copied}`) : t("maintenance.phraseDesc")}
            </span>
            <span>
              <code>{phrase}</code>
              <IqujiIconButton
                compact
                icon={
                  <OpsIcon decorative name={copied === "copied" ? "check" : "copy"} size={12} />
                }
                label={t("common.copyTarget", { target: t("maintenance.phraseLabel") })}
                disabled={disabled}
                onClick={() => void copy()}
                variant="ghost"
              />
            </span>
          </div>
        }
      >
        <IqujiInput
          ref={inputRef}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={input}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t("maintenance.phrasePlaceholder")}
        />
      </IqujiField>
      {matched && <OpsIcon decorative name="check" strokeWidth={2.2} size={16} />}
    </div>
  );
}
