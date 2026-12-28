import { IqujiButton, IqujiField, IqujiInput, IqujiSelect } from "@iquji-community/web-component";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { fetchServers } from "./api";

export function EnvironmentMirrors({ serverId, onEdit }: { serverId: string; onEdit: () => void }) {
  const { t } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const server = servers.data?.items.find((item) => item.id === serverId);
  const profile = server?.platformProfile;
  if (!server) return null;
  const initialRepo = String(profile?.dockerRepoMirror || "auto");
  const initialRegistry = String(profile?.dockerRegistryMirrorUrl ?? "");
  const repoLabel =
    {
      auto: t("environmentOverview.repoAuto"),
      official: t("environmentOverview.repoOfficial"),
      aliyun: t("environmentOverview.repoAliyun"),
      tencent: t("environmentOverview.repoTencent"),
      tsinghua: t("environmentOverview.repoTsinghua"),
    }[initialRepo] ?? initialRepo;
  return (
    <section className="ops-environment-block">
      <div className="ops-environment-block__head">
        <h3>{t("environmentOverview.downloads")}</h3>
        <IqujiButton
          compact
          variant="secondary"
          className="ops-environment-mirrors-edit"
          iconStart={<OpsIcon decorative name="pencil" size={13} strokeWidth={1.7} />}
          onClick={onEdit}
        >
          {t("environmentOverview.editDownloads")}
        </IqujiButton>
      </div>
      <dl className="ops-environment-mirrors-summary">
        <div>
          <dt>{t("tutorial.guide.dockerRepoMirror")}</dt>
          <dd>
            {repoLabel}
            {initialRepo === "auto" && <span>AUTO</span>}
          </dd>
        </div>
        <div>
          <dt>{t("servers.dockerRegistryMirrorUrl")}</dt>
          <dd>{initialRegistry || t("environmentOverview.registryDefault")}</dd>
        </div>
      </dl>
    </section>
  );
}

/** 编辑器独立挂载，切换详情弹窗时保留表单和保存状态。 */
export function EnvironmentMirrorsEditor({
  serverId,
  open,
  suspended = false,
  onClose,
}: {
  serverId: string;
  open: boolean;
  suspended?: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const server = servers.data?.items.find((item) => item.id === serverId);
  const [repo, setDockerRepoMirror] = useState<string>();
  const [registry, setDockerRegistryMirrorUrl] = useState<string>();
  const initialRepo = String(server?.platformProfile?.dockerRepoMirror || "auto");
  const initialRegistry = String(server?.platformProfile?.dockerRegistryMirrorUrl ?? "");
  const repoChanged = repo !== undefined && repo !== initialRepo;
  const registryChanged = registry !== undefined && registry.trim() !== initialRegistry;
  const save = useMutation({
    mutationFn: () =>
      fetchJson(`servers/${encodeURIComponent(serverId)}/platform-profile`, {
        method: "PUT",
        body: {
          ...(repoChanged ? { dockerRepoMirror: repo } : {}),
          ...(registryChanged ? { dockerRegistryMirrorUrl: registry.trim() } : {}),
        },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["servers"] });
      onClose();
    },
  });
  if (!server) return null;
  return (
    <FormDialog
      open={open && !suspended}
      mandatory={save.isPending}
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={t("environmentOverview.editDownloads")}
      closeLabel={t("common.close")}
      layout="compact"
      size="md"
      width="min(92vw, 520px)"
      actions={
        <>
          <IqujiButton variant="secondary" disabled={save.isPending} onClick={onClose}>
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            disabled={!repoChanged && !registryChanged}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {t("common.save")}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-form-stack ops-environment-mirrors">
        <IqujiField
          label={t("tutorial.guide.dockerRepoMirror")}
          description={t("environmentOverview.repoHelp")}
        >
          <IqujiSelect
            disabled={save.isPending}
            value={repo ?? initialRepo}
            options={[
              { value: "auto", label: t("environmentOverview.repoAuto") },
              { value: "official", label: t("environmentOverview.repoOfficial") },
              { value: "aliyun", label: t("environmentOverview.repoAliyun") },
              { value: "tencent", label: t("environmentOverview.repoTencent") },
              { value: "tsinghua", label: t("environmentOverview.repoTsinghua") },
            ]}
            onValueChange={(value) => {
              save.reset();
              setDockerRepoMirror(value ?? "auto");
            }}
          />
        </IqujiField>
        <IqujiField
          label={t("servers.dockerRegistryMirrorUrl")}
          description={t("environmentOverview.registryHelp")}
        >
          <IqujiInput
            disabled={save.isPending}
            value={registry ?? initialRegistry}
            onChange={(event) => {
              save.reset();
              setDockerRegistryMirrorUrl(event.currentTarget.value);
            }}
            placeholder="https://mirror.example.com"
          />
        </IqujiField>
        {save.error && <p role="alert">{errorMessage(save.error, t)}</p>}
        <span role="status" className="ops-shared-environment__meta">
          {t("environmentOverview.downloadHint")}
        </span>
      </div>
    </FormDialog>
  );
}
