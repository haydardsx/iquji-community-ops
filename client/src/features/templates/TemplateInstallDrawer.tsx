import {
  IqujiBadge,
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import {
  type ApplicationTemplate,
  fetchProjectApplications,
  fetchProjects,
} from "@/features/projects/api";
import { fetchSecretAssets } from "@/features/secrets/api";
import { fetchServers } from "@/features/servers/api";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  installTemplate,
  previewTemplateInstall,
  type TemplateInstallInput,
  type TemplateInstallPreview,
} from "./api";
import { TemplatePluginBindings } from "./TemplatePluginBindings";

export function TemplateInstallDrawer({
  template,
  onClose,
  initialApplicationId,
}: {
  template: ApplicationTemplate | null;
  onClose: () => void;
  initialApplicationId?: string;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const operation = useConfirmedOperation();
  const resetOperation = useEffectEvent(operation.reset);
  const [projectId, setProjectId] = useState("");
  const [input, setInput] = useState<TemplateInstallInput>({
    applicationId: initialApplicationId ?? "",
    name: "",
    roles: {},
    runtimeServerIds: [],
    slotServers: {},
    secretBindings: {},
    pluginBindings: [],
  });
  const [preview, setPreview] = useState<TemplateInstallPreview | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [bindingsValid, setBindingsValid] = useState(true);
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    enabled: Boolean(template),
  });
  const initialAsset = useQuery({
    queryKey: ["application-asset", initialApplicationId],
    queryFn: () =>
      fetchJson<{ projectId: string }>(`projects/applications/${initialApplicationId}`),
    enabled: Boolean(initialApplicationId && template),
  });
  useEffect(() => {
    if (initialAsset.data) setProjectId(initialAsset.data.projectId);
  }, [initialAsset.data]);
  const apps = useQuery({
    queryKey: ["project-applications", projectId],
    queryFn: () => fetchProjectApplications(projectId),
    enabled: Boolean(projectId && template),
  });
  const servers = useQuery({
    queryKey: ["servers"],
    queryFn: fetchServers,
    enabled: Boolean(template),
  });
  useEffect(() => {
    if (template) {
      setInput({
        applicationId: initialApplicationId ?? "",
        name: template.name,
        roles: {},
        runtimeServerIds: [],
        slotServers: {},
        secretBindings: {},
        pluginBindings: [],
      });
      setPreview(null);
      setFailure(null);
      resetOperation();
    }
  }, [template, initialApplicationId]);
  const update = (patch: Partial<TemplateInstallInput>) => {
    setInput((value) => ({ ...value, ...patch }));
    setPreview(null);
  };
  const source = template?.config.sourceConfig as Record<string, unknown> | undefined;
  const services = template?.config.services as
    | { slotKey: string; serviceName: string }[]
    | undefined;
  const providerAction = template?.plugins?.some((item) => item.role === "runtime" && item.action);
  const slots = providerAction ? [] : (services ?? []);
  const variables = (template?.config.environmentVariables ?? []) as Record<string, unknown>[];
  const secretFields = (providerAction ? [] : variables)
    .filter((v) => v.valueSource === "secret_ref")
    .map((v) => ({
      key: `${v.stage ?? "runtime"}:${v.scope ?? "global"}:${v.serviceSlotKey ?? ""}:${v.key}`,
      label: String(v.key),
    }));
  if (!providerAction && source?.provider === "git")
    secretFields.unshift({ key: "source", label: t("templateInstall.sourceSecret") });
  const secrets = useQuery({
    queryKey: ["secrets", "assets"],
    queryFn: fetchSecretAssets,
    enabled: secretFields.length > 0,
  });
  const serverOptions = (servers.data?.items ?? []).map((server) => ({
    value: server.id,
    label: server.name,
  }));
  const roles = new Set([
    "runtime",
    ...(template?.plugins ?? []).map((item) => item.role),
    ...(source?.provider === "git" ? ["build"] : []),
  ]);
  const submit = async () => {
    if (!template || !bindingsValid) throw Error("AUTOMATION_FORM_INVALID");
    setBusy(true);
    setFailure(null);
    try {
      if (!preview) {
        setPreview(await previewTemplateInstall(template.id, input));
        return;
      }
      const receipt = await operation.submit({
        action: "install_application_template",
        targetKind: "application_asset",
        targetId: input.applicationId,
        label: t("templateInstall.install"),
        create: (key) =>
          installTemplate(template.id, { ...input, revision: preview.revision }, key),
      });
      for (const key of [["deployments"], ["project-applications"], ["plugins"]])
        void client.invalidateQueries({ queryKey: key });
      onClose();
      return receipt;
    } catch (error) {
      setFailure(error);
      throw error;
    } finally {
      setBusy(false);
    }
  };
  useAutomationForm(
    "template.install",
    Boolean(template),
    input.applicationId,
    { name: input.name },
    { name: (value) => update({ name: value }) },
    onClose,
    async () => {
      if (!preview || busy || !input.applicationId) throw Error("AUTOMATION_FORM_INVALID");
      return await submit();
    },
  );
  return (
    <InspectorDrawer
      open={Boolean(template)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t("templateInstall.title", { name: template?.name ?? "" })}
      description={t("templateInstall.description")}
      size="lg"
      footer={
        <>
          <IqujiButton variant="secondary" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            data-ops-guide-command="submit"
            disabled={
              !bindingsValid ||
              busy ||
              !input.applicationId ||
              !input.name.trim() ||
              !input.roles.runtime
            }
            loading={busy}
            onClick={() => void submit().catch(() => undefined)}
          >
            {t(preview ? "templateInstall.confirm" : "templates.preview")}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-form-stack" data-ops-guide-form="template.install">
        {failure ? (
          <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
        ) : null}
        <fieldset disabled={busy} className="ops-template-install-fields">
          <div className="ops-form-grid">
            <IqujiField label={t("projects.title")} required>
              <IqujiSelect
                value={projectId || null}
                options={(projects.data?.items ?? []).map((project) => ({
                  value: project.id,
                  label: project.name,
                }))}
                onValueChange={(id) => {
                  setProjectId(id ?? "");
                  update({ applicationId: "", pluginBindings: [], secretBindings: {} });
                }}
              />
            </IqujiField>
            <IqujiField label={t("apps.title")} required>
              <IqujiSelect
                value={input.applicationId || null}
                options={(apps.data?.items ?? []).map((app) => ({
                  value: app.id,
                  label: app.name,
                }))}
                onValueChange={(id) =>
                  update({ applicationId: id ?? "", pluginBindings: [], secretBindings: {} })
                }
              />
            </IqujiField>
            <IqujiField label={t("deployments.name")} required>
              <IqujiInput
                value={input.name}
                data-ops-guide-field="name"
                onChange={(event) => update({ name: event.currentTarget.value })}
              />
            </IqujiField>
          </div>
          <section className="ops-form-section">
            <h5>{t("templateInstall.roles")}</h5>
            <div className="ops-form-grid">
              {[...roles].map((role) => (
                <IqujiField
                  key={role}
                  label={t(`templateInstall.${role}` as "templateInstall.runtime")}
                  required
                >
                  <IqujiSelect
                    value={input.roles[role] || null}
                    options={serverOptions}
                    onValueChange={(id) =>
                      update({
                        roles: { ...input.roles, [role]: id ?? "" },
                        pluginBindings: [],
                        ...(role === "runtime"
                          ? { runtimeServerIds: id ? [id] : [], slotServers: {} }
                          : {}),
                      })
                    }
                  />
                </IqujiField>
              ))}
              {slots.map((slot) => (
                <IqujiField
                  key={slot.slotKey}
                  label={t("templateInstall.slot", { name: slot.serviceName })}
                >
                  <IqujiSelect
                    value={input.slotServers[slot.slotKey] || input.roles.runtime || null}
                    options={serverOptions}
                    onValueChange={(id) => {
                      const slotServers = { ...input.slotServers, [slot.slotKey]: id ?? "" };
                      update({
                        slotServers,
                        runtimeServerIds: [
                          ...new Set(
                            [input.roles.runtime, ...Object.values(slotServers)].filter(Boolean),
                          ),
                        ],
                      });
                    }}
                  />
                </IqujiField>
              ))}
            </div>
          </section>
          {secretFields.length > 0 && (
            <section className="ops-form-section">
              <h5>{t("templateInstall.secrets")}</h5>
              <div className="ops-form-grid">
                {secretFields.map((field) => (
                  <IqujiField key={field.key} label={field.label}>
                    <IqujiSelect
                      value={input.secretBindings[field.key] || null}
                      options={(secrets.data?.items ?? []).map((secret) => ({
                        value: secret.secretRef,
                        label: secret.name,
                      }))}
                      onValueChange={(ref) =>
                        update({
                          secretBindings: { ...input.secretBindings, [field.key]: ref ?? "" },
                        })
                      }
                    />
                  </IqujiField>
                ))}
              </div>
            </section>
          )}
          {template && (
            <TemplatePluginBindings
              key={JSON.stringify([template.id, input.applicationId, input.roles])}
              template={template}
              roles={input.roles}
              servers={servers.data?.items ?? []}
              value={input.pluginBindings}
              onValidity={setBindingsValid}
              onChange={(pluginBindings) => update({ pluginBindings })}
            />
          )}
          <IqujiField
            label={t("templateInstall.resume")}
            description={t("templateInstall.resumeHint")}
          >
            <IqujiInput
              value={input.resumeOperationId ?? ""}
              onChange={(event) => update({ resumeOperationId: event.currentTarget.value })}
            />
          </IqujiField>
        </fieldset>
        {preview && (
          <section className="ops-form-section">
            <h5>{t("templateInstall.review")}</h5>
            <p>{preview.plan.name}</p>
            {preview.plan.plugins.map((item) => (
              <div className="ops-template-plugin" key={`${item.pluginId}:${item.serverId}`}>
                <strong>
                  {item.packageSnapshot.id}
                  {item.action ? ` · ${item.action}` : ""}
                </strong>
                <span>
                  {preview.plan.servers.find((server) => server.id === item.serverId)?.name}
                </span>
                <IqujiBadge tone={item.status === "reuse" ? "neutral" : "info"}>
                  {t(item.status === "reuse" ? "templateInstall.reuse" : "templateInstall.install")}
                </IqujiBadge>
                {item.permissions?.length ? <small>{item.permissions.join(", ")}</small> : null}
              </div>
            ))}
            <p className="ops-muted">{t("templateInstall.reviewHint")}</p>
          </section>
        )}
      </div>
    </InspectorDrawer>
  );
}
