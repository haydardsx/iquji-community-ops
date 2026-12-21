import { IqujiButton } from "@iquji-community/web-component";
import { IqujiSettingsActionRow } from "@iquji-community/web-component/patterns";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { openExternalUrl } from "@/shared/desktop/external-url";
import { useI18n } from "@/shared/i18n";

const releaseSchema = z.object({
  currentVersion: z.string(),
  latestVersion: z.string(),
  updateAvailable: z.boolean(),
  releaseUrl: z
    .string()
    .regex(
      /^https:\/\/github\.com\/haydardsx\/iquji-community-ops\/releases\/tag\/v?\d+\.\d+\.\d+$/,
    ),
});

export function ReleaseUpdateRow() {
  const { t } = useI18n();
  const check = useMutation({
    mutationFn: async () => releaseSchema.parse(await fetchJson("platform/releases/latest")),
  });
  const download = useMutation({ mutationFn: (url: string) => openExternalUrl(url) });
  const release = check.data;
  return (
    <IqujiSettingsActionRow
      label={t("settings.releaseUpdate")}
      description={
        check.isError
          ? errorMessage(check.error, t)
          : download.isError
            ? errorMessage(download.error, t)
            : release
              ? release.updateAvailable
                ? t("settings.releaseAvailable", { version: release.latestVersion })
                : t("settings.releaseCurrent")
              : t("settings.releaseSource")
      }
      action={
        <div className="ops-settings-update-actions">
          {release?.updateAvailable ? (
            <IqujiButton
              compact
              onClick={() => download.mutate(release.releaseUrl)}
              variant="primary"
            >
              {t("settings.releaseDownload")}
            </IqujiButton>
          ) : null}
          <IqujiButton
            compact
            data-ops-guide-action="release.check"
            data-ops-guide-object="workspace"
            loading={check.isPending}
            onClick={() => {
              download.reset();
              check.mutate();
            }}
            variant="secondary"
          >
            {t("settings.releaseCheck")}
          </IqujiButton>
        </div>
      }
    />
  );
}
