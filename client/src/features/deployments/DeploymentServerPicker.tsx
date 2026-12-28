import { IqujiButton } from "@iquji-community/web-component";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { Server } from "@/contracts/types";
import {
  type ServerCheck,
  selectedReady,
  useServerChecks,
} from "@/features/projects/deployment-eligibility";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import "./deployment-server-picker.css";

interface PickerProps {
  deploymentId: string;
  servers: Server[];
  runtimeKind: "docker" | "swarm";
  phase: "build" | "service";
  selected: string[];
  onChange: (ids: string[]) => void;
  onReadyChange?: (ready: boolean) => void;
  disabled: boolean;
  multiple?: boolean;
}

export function ServerRepair({
  serverId,
  check,
  refresh,
  disabled,
}: {
  serverId: string;
  check?: ServerCheck;
  refresh: () => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate({ from: "/plugins" });
  const action = check?.action;
  const label =
    action === "instance"
      ? check?.installed
        ? "manageInstance"
        : "installInstance"
      : action === "build"
        ? check?.installed
          ? "manageBuilder"
          : "installBuilder"
        : action === "docker"
          ? check?.installed
            ? "manageDocker"
            : "installDocker"
          : action === "swarm"
            ? "manageSwarm"
            : "recheck";
  return (
    <IqujiButton
      compact
      allowLabelWrap
      disabled={disabled}
      variant="text"
      onClick={() => {
        if (action === "docker" || action === "swarm") {
          void navigate({ to: "/servers", search: { serverId, tab: "runtime", resource: action } });
        } else if (action === "instance" || action === "build") {
          void navigate({
            to: "/plugins",
            search: (current) => ({
              ...current,
              pluginId: "iquops-deploy",
              tab: action === "build" ? "jenkins" : "instances",
              serverId,
              instanceId: check?.instanceId,
              drawer: undefined,
            }),
          });
        } else refresh();
      }}
    >
      {t(`deploymentConfig.${label}`)}
    </IqujiButton>
  );
}

export function serverIssue(check?: ServerCheck) {
  switch (check?.action) {
    case "docker":
      return check.installed
        ? "deploymentSwarm.dockerUnavailable"
        : "deploymentSwarm.dockerMissing";
    case "instance":
      return check.installed
        ? "deploymentSwarm.instanceUnavailable"
        : "deploymentSwarm.instanceMissing";
    case "build":
      return check.installed
        ? "deploymentSwarm.builderUnavailable"
        : "deploymentSwarm.builderMissing";
    case "probe":
      return "deploymentSwarm.sshUnavailable";
    default:
      return "deploymentSetup.readinessFailed";
  }
}

export function DeploymentServerPicker({
  deploymentId,
  servers,
  runtimeKind,
  phase,
  selected,
  onChange,
  onReadyChange,
  disabled,
  multiple,
}: PickerProps) {
  const { t } = useI18n();
  const query = useServerChecks(deploymentId, phase, runtimeKind);
  const rows = !query.isError ? query.data?.servers : undefined;
  const missing = selected.filter((id) => !servers.some((server) => server.id === id));
  const ready = !missing.length && selectedReady(selected, rows);
  useEffect(() => {
    onReadyChange?.(ready);
  }, [ready, onReadyChange]);
  return (
    <div className="ops-deploy-node-grid">
      {servers.length === 0 && <p className="ops-muted">{t("deploymentConfig.noServers")}</p>}
      {servers.map(({ id, name }) => {
        const check = rows?.find((row) => row.serverId === id);
        const chosen = selected.includes(id);
        const blocked = !query.isLoading && !check?.eligible;
        const description = query.isLoading
          ? t("deploymentSetup.checking")
          : blocked
            ? t(serverIssue(check))
            : ["Docker", t("pluginPurpose.deployInstance"), phase === "build" && "Jenkins"]
                .filter(Boolean)
                .join(" · ");
        return (
          <div className="ops-deploy-node" data-selected={chosen || undefined} key={id}>
            <IqujiButton
              className="ops-deploy-node__option"
              variant="ghost"
              allowLabelWrap
              disabled={disabled || (!check?.eligible && !(chosen && multiple))}
              aria-pressed={chosen}
              onClick={() =>
                onChange(
                  multiple
                    ? chosen
                      ? selected.filter((value) => value !== id)
                      : [...selected, id]
                    : [id],
                )
              }
            >
              <OpsIcon decorative name="server" size={18} />
              <span className="ops-deployment-setup__copy">
                <strong>{name}</strong>
                <small data-error={blocked || undefined}>{description}</small>
              </span>
              <span
                className="ops-deployment-setup__indicator"
                aria-hidden="true"
                data-multiple={multiple || undefined}
              >
                {chosen && <OpsIcon decorative name="check" size={13} strokeWidth={2.5} />}
              </span>
            </IqujiButton>
            {blocked && (
              <div className="ops-deploy-node__actions">
                <ServerRepair
                  serverId={id}
                  check={check}
                  refresh={() => void query.refetch()}
                  disabled={disabled}
                />
              </div>
            )}
          </div>
        );
      })}
      {missing.map((id) => (
        <div key={id} className="ops-deploy-node ops-deploy-node--missing">
          <span>{t("projects.invalidServerScope")}</span>
          <IqujiButton
            variant="text"
            compact
            disabled={disabled}
            onClick={() => onChange(selected.filter((value) => value !== id))}
          >
            {t("common.remove")}
          </IqujiButton>
        </div>
      ))}
    </div>
  );
}
