import { IqujiButton, IqujiIconButton, IqujiPopover } from "@iquji-community/web-component";
import { useState } from "react";
import type { ApplicationRuntime } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { CopyButton } from "@/shared/ui/copy-button";
import { OpsIcon } from "@/shared/ui/ops-icon";

export function ApplicationVersionInfo({
  current,
  runtime,
  loading,
  failed,
  guide,
  onDetails,
}: {
  current?: string;
  runtime?: ApplicationRuntime;
  loading: boolean;
  failed: boolean;
  guide: boolean;
  onDetails: () => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const checkedAt = runtime?.checkedAt;
  const summary =
    failed || runtime?.availability === "unavailable"
      ? t("projects.runtimeUnavailable")
      : runtime?.availability === "available"
        ? t("deploymentConfig.running", {
            count: runtime.services.filter((service) => service.runningReplicas > 0).length,
          })
        : loading
          ? t("apps.statusChecking")
          : t("state.not_deployed");
  return (
    <IqujiPopover
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="end"
      sideOffset={10}
      collisionPadding={12}
      popupClassName="ops-version-popover"
      trigger={
        <IqujiIconButton
          label={t("projects.versionAndCheck")}
          data-ops-guide-action={guide ? "application_generations" : undefined}
          icon={
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z" />
              <path d="M7 7h.01" />
            </svg>
          }
        />
      }
    >
      {current && (
        <div>
          <span>{t("projects.generationsCurrent")}</span>
          <strong>
            <code>{current}</code>
            <CopyButton label={t("projects.generationsCurrent")} value={current} />
          </strong>
        </div>
      )}
      {checkedAt && (
        <div>
          <span>{t("projects.runtimeCheckedAt")}</span>
          <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleString(locale)}</time>
        </div>
      )}
      <footer>
        <span>{summary}</span>
        <IqujiButton
          variant="text"
          compact
          iconEnd={<OpsIcon decorative name="arrow-right" size={13} />}
          onClick={() => {
            setOpen(false);
            onDetails();
          }}
        >
          {t("deploymentConfig.details")}
        </IqujiButton>
      </footer>
    </IqujiPopover>
  );
}
