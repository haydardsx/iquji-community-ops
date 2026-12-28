import {
  IqujiField,
  IqujiIconButton,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import type { ReactNode } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { PROBE_DEFAULT_PORT } from "./mappings";
import type { TunnelMappingInput } from "./types";

const LOCAL_HOSTS = [
  { label: "127.0.0.1", value: "127.0.0.1" },
  { label: "localhost", value: "localhost" },
  { label: "::1", value: "::1" },
];

const ENTRYPOINTS = [
  { label: "HTTP · 80", value: "web" },
  { label: "HTTPS · 443", value: "websecure" },
];

/** 单条隧道映射的分层紧凑字段组：第一行目标端点，第二行公网曝光。 */
export function TunnelMappingFields({
  domainNames,
  domainsLoading,
  index,
  mapping,
  onChange,
  onEntrypointChange,
  onRemove,
  section = "all",
  certificateField,
}: {
  domainNames: string[];
  domainsLoading: boolean;
  index: number;
  mapping: TunnelMappingInput;
  onChange: (next: TunnelMappingInput) => void;
  onEntrypointChange: (entrypoint: string) => void;
  onRemove?: () => void;
  section?: "all" | "target" | "access";
  certificateField?: ReactNode;
}) {
  const { t } = useI18n();
  const probe = mapping.targetType === "http_probe";
  const hasDomain = mapping.publicDomain !== "";
  const domainIsUnknown = hasDomain && !domainNames.includes(mapping.publicDomain);
  const needsDomain = !hasDomain && mapping.publicScheme === "https";
  const patch = (next: Partial<TunnelMappingInput>) => onChange({ ...mapping, ...next });

  return (
    <div className="ops-tunnel-mapping-form">
      <div className="ops-tunnel-mapping-form__head">
        <span className="ops-tunnel-mapping-form__index">
          {t("tunnels.mappingIndex", { index: index + 1 })}
        </span>
        <div className="ops-tunnel-mapping__actions">
          <IqujiSelect
            aria-label={t("tunnels.mappingTypeAria", { index: index + 1 })}
            compact
            onValueChange={(value) =>
              patch({
                localHost: "127.0.0.1",
                localPort: value === "http_probe" ? PROBE_DEFAULT_PORT : 3000,
                targetType: value === "http_probe" ? "http_probe" : "local_service",
              })
            }
            options={[
              { label: t("tunnels.typeLocalService"), value: "local_service" },
              { label: t("tunnels.typeHttpProbe"), value: "http_probe" },
            ]}
            value={mapping.targetType}
          />
          {onRemove ? (
            <IqujiIconButton
              compact
              variant="ghost"
              label={t("tunnels.removeMapping")}
              icon={<IqujiIcon decorative name="trash" size={14} />}
              onClick={onRemove}
            />
          ) : null}
        </div>
      </div>

      {section !== "access" ? (
        <div className="ops-form-grid">
          <IqujiField className="ops-col-span-2" label={t("tunnels.fieldName")} required>
            <IqujiInput
              onChange={(event) => patch({ name: event.currentTarget.value })}
              placeholder={t("tunnels.fieldNamePlaceholder")}
              value={mapping.name}
            />
          </IqujiField>
          {probe ? (
            <IqujiField className="ops-col-span-2" label={t("tunnels.fieldLocalTarget")}>
              <IqujiInput readOnly value={t("tunnels.builtInProbe")} />
            </IqujiField>
          ) : (
            <>
              <IqujiField label={t("tunnels.fieldLocalHost")}>
                <IqujiSelect
                  onValueChange={(value) => patch({ localHost: value ?? "127.0.0.1" })}
                  options={LOCAL_HOSTS}
                  value={mapping.localHost}
                />
              </IqujiField>
              <IqujiField label={t("tunnels.fieldLocalPort")} required>
                <IqujiInput
                  min={1}
                  onChange={(event) => patch({ localPort: Number(event.currentTarget.value) || 0 })}
                  type="number"
                  value={mapping.localPort}
                />
              </IqujiField>
            </>
          )}
        </div>
      ) : null}

      {section !== "target" ? (
        <div className="ops-form-grid">
          <IqujiField
            label={t(hasDomain ? "tunnels.fieldFrpsProxyPort" : "tunnels.fieldPublishedProxyPort")}
            required
          >
            <IqujiInput
              min={1024}
              onChange={(event) => patch({ frpsProxyPort: Number(event.currentTarget.value) || 0 })}
              type="number"
              value={mapping.frpsProxyPort}
            />
          </IqujiField>
          {hasDomain || needsDomain ? (
            <IqujiField label={t("tunnels.fieldPublicEntry")}>
              <IqujiSelect
                onValueChange={(value) => onEntrypointChange(value ?? "web")}
                options={hasDomain ? ENTRYPOINTS : [ENTRYPOINTS[0]]}
                value={mapping.entrypoint}
              />
            </IqujiField>
          ) : null}
          <IqujiField
            className="ops-col-span-2"
            error={
              needsDomain
                ? t("tunnels.fieldPublicDomainRequired")
                : domainIsUnknown && !domainsLoading
                  ? t("tunnels.fieldPublicDomainUnregistered")
                  : undefined
            }
            label={t("tunnels.fieldPublicDomain")}
          >
            <IqujiSelect
              aria-busy={domainsLoading}
              onValueChange={(value) =>
                patch(
                  value
                    ? { publicDomain: value }
                    : { entrypoint: "web", publicDomain: "", publicScheme: "http" },
                )
              }
              options={[
                {
                  label: domainsLoading
                    ? t("common.loading")
                    : t("tunnels.fieldPublicDomainDirect"),
                  value: "",
                },
                ...domainNames.map((domain) => ({ label: domain, value: domain })),
                ...(domainIsUnknown
                  ? [{ disabled: true, label: mapping.publicDomain, value: mapping.publicDomain }]
                  : []),
              ]}
              value={mapping.publicDomain}
            />
          </IqujiField>
          <IqujiField
            className="ops-col-span-2"
            description={hasDomain ? undefined : t("tunnels.fieldDirectPathHint")}
            label={t("tunnels.fieldPathPrefix")}
          >
            <IqujiInput
              onChange={(event) => patch({ publicPathPrefix: event.currentTarget.value })}
              placeholder="/"
              value={mapping.publicPathPrefix}
            />
          </IqujiField>
        </div>
      ) : null}
      {section !== "target" && mapping.publicScheme === "https" ? certificateField : null}
    </div>
  );
}
