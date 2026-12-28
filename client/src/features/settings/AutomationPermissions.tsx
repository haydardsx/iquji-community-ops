import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiSelect,
  IqujiTooltip,
} from "@iquji-community/web-component";
import { useMemo, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import {
  type Command,
  changePermissionLevel,
  describeScopeSummary,
  exactPluginTarget,
  type Level,
  type PolicyDraft,
  permissionLevel,
} from "./automation-permissions";
import { McpScopeDialog } from "./McpScopeDialog";
import "./mcp-client-permissions.css";

export interface AutomationPermissionsProps {
  commands: Command[];
  draft: PolicyDraft;
  setDraft: (draft: PolicyDraft) => void;
  disabled: boolean;
}

/**
 * MCP 客户端抽屉内的平整工具权限清单
 */
export function AutomationPermissions({
  commands,
  draft,
  setDraft,
  disabled,
}: AutomationPermissionsProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [scopeCommand, setScopeCommand] = useState<Command | null>(null);

  const editable = useMemo(() => commands.filter((cmd) => cmd.name !== "action_guide"), [commands]);

  const groups = useMemo(() => [...new Set(editable.map((cmd) => cmd.group))], [editable]);

  const filteredCommands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return editable.filter((cmd) => {
      if (groupFilter !== "all" && cmd.group !== groupFilter) return false;

      const scopes = draft[cmd.name] ?? {};
      const level = permissionLevel(scopes);
      if (statusFilter === "allowed" && level === "disabled") return false;
      if (statusFilter === "denied" && level !== "disabled") return false;
      if (statusFilter === "direct" && !scopes.direct) return false;

      if (q) {
        const title = t(`automation.label.${cmd.name}`).toLowerCase();
        const desc = t(`automation.effect.${cmd.name}`).toLowerCase();
        const name = cmd.name.toLowerCase();
        const groupLabel = t(`automation.group.${cmd.group}`).toLowerCase();
        return title.includes(q) || desc.includes(q) || name.includes(q) || groupLabel.includes(q);
      }
      return true;
    });
  }, [editable, groupFilter, statusFilter, draft, searchQuery, t]);

  const activeGroups = useMemo(
    () => [...new Set(filteredCommands.map((cmd) => cmd.group))],
    [filteredCommands],
  );

  const handleLevelChange = (cmd: Command, next: Level) => {
    const updated = changePermissionLevel(draft, cmd.name, next);
    setDraft(updated);
    if (
      (next === "mixed" || (next !== "disabled" && exactPluginTarget(cmd.name))) &&
      cmd.fields?.includes("target")
    ) {
      setScopeCommand(cmd);
    }
  };

  return (
    <div className="ops-mcp-permissions">
      <div className="ops-mcp-toolbar">
        <label className="ops-mcp-toolbar__search" htmlFor="ops-mcp-tool-search">
          <span aria-hidden="true" className="ops-mcp-search-icon">
            <IqujiIcon decorative name="search" size={15} />
          </span>
          <IqujiInput
            className="ops-mcp-search-input"
            aria-label={t("automation.searchPlaceholder")}
            id="ops-mcp-tool-search"
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            placeholder={t("automation.searchPlaceholder")}
            value={searchQuery}
          />
        </label>
        <div className="ops-mcp-toolbar__filters">
          <IqujiSelect
            aria-label={t("automation.filterAllGroups")}
            className="ops-mcp-filter-select"
            compact
            onValueChange={(v) => setGroupFilter(v ?? "all")}
            options={[
              { value: "all", label: t("automation.filterAllGroups") },
              ...groups.map((g) => ({
                value: g,
                label: t(`automation.group.${g}`),
              })),
            ]}
            value={groupFilter}
          />
          <IqujiSelect
            aria-label={t("automation.filterAllLevels")}
            className="ops-mcp-filter-select"
            compact
            onValueChange={(v) => setStatusFilter(v ?? "all")}
            options={[
              { value: "all", label: t("automation.filterAllLevels") },
              { value: "allowed", label: t("automation.filterAllowed") },
              { value: "direct", label: t("automation.filterDirect") },
              { value: "denied", label: t("automation.filterDenied") },
            ]}
            value={statusFilter}
          />
        </div>
      </div>

      {filteredCommands.length === 0 ? (
        <IqujiEmptyState
          action={
            <IqujiButton
              compact
              onClick={() => {
                setSearchQuery("");
                setGroupFilter("all");
                setStatusFilter("all");
              }}
              variant="secondary"
            >
              {t("automation.clearFilters")}
            </IqujiButton>
          }
          icon={<IqujiIcon decorative name="search" size={24} />}
          title={t("automation.noMatchingCommands")}
        />
      ) : (
        <div className="ops-mcp-groups">
          {activeGroups.map((group) => {
            const groupCmds = filteredCommands.filter((cmd) => cmd.group === group);
            return (
              <section className="ops-mcp-group" key={group}>
                <header className="ops-mcp-group__header">
                  <span className="ops-mcp-group__name">
                    <span aria-hidden="true" className="ops-mcp-group__dot" />
                    <span>{t(`automation.group.${group}`)}</span>
                    <span className="ops-mcp-group__code">
                      {t(`automation.groupCode.${group}`)}
                    </span>
                  </span>
                  <span className="ops-mcp-group__count">
                    {
                      editable.filter(
                        (cmd) =>
                          cmd.group === group &&
                          permissionLevel(draft[cmd.name] ?? {}) !== "disabled",
                      ).length
                    }
                    {" / "}
                    {editable.filter((cmd) => cmd.group === group).length}{" "}
                    {t("automation.groupItemsSuffix")}
                  </span>
                </header>

                <div className="ops-mcp-tool-grid">
                  {groupCmds.map((cmd) => {
                    const scopes = draft[cmd.name] ?? {};
                    const level = permissionLevel(scopes);
                    const hasTargets = Boolean(cmd.fields?.includes("target"));
                    const isActive = level !== "disabled";
                    const scopeMeta = isActive ? describeScopeSummary(scopes, cmd, t) : null;

                    const levelOptions = cmd.guide
                      ? [
                          { value: "disabled", label: t("automation.filterDenied") },
                          { value: "guide", label: t("automation.guideOnly") },
                          { value: "direct", label: t("automation.enabled") },
                          ...(hasTargets
                            ? [{ value: "mixed", label: t("automation.mixedModes") }]
                            : []),
                        ]
                      : [
                          { value: "disabled", label: t("automation.filterDenied") },
                          { value: "direct", label: t("automation.enabled") },
                        ];

                    return (
                      <article className="ops-mcp-row" key={cmd.name}>
                        <div className="ops-mcp-row__info">
                          <div className="ops-mcp-row__title-line">
                            <span className="ops-mcp-row__title">
                              {t(`automation.label.${cmd.name}`)}
                            </span>
                            <IqujiTooltip content={t(`automation.effect.${cmd.name}`)}>
                              <IqujiIconButton
                                className="ops-mcp-info-button"
                                compact
                                icon={<IqujiIcon decorative name="circle-info" size={14} />}
                                label={t(`automation.effect.${cmd.name}`)}
                                variant="ghost"
                              />
                            </IqujiTooltip>
                          </div>
                          <code className="ops-mcp-row__code">{cmd.name}</code>
                          {hasTargets && scopeMeta ? (
                            <div className="ops-mcp-scope-row">
                              <IqujiBadge
                                className="ops-mcp-scope-pill"
                                tone={scopeMeta.invalid ? "warning" : "neutral"}
                              >
                                {scopeMeta.label}
                              </IqujiBadge>
                              <IqujiButton
                                className="ops-mcp-scope-button"
                                compact
                                disabled={disabled}
                                iconStart={
                                  <IqujiIcon decorative name="sliders-horizontal" size={11} />
                                }
                                onClick={() => setScopeCommand(cmd)}
                                variant="secondary"
                              >
                                {t("automation.scopeBtn")}
                              </IqujiButton>
                            </div>
                          ) : null}
                        </div>

                        <div className="ops-mcp-row__bottom">
                          <IqujiSelect
                            aria-label={t(`automation.label.${cmd.name}`)}
                            className={`ops-mcp-status-select ops-mcp-status-select--${level}`}
                            compact
                            disabled={disabled}
                            iconStart={<span className="ops-mcp-status-dot" />}
                            onValueChange={(v) => {
                              if (
                                v === "disabled" ||
                                v === "guide" ||
                                v === "direct" ||
                                v === "mixed"
                              ) {
                                handleLevelChange(cmd, v);
                              }
                            }}
                            options={levelOptions}
                            value={level}
                          />
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <McpScopeDialog
        command={scopeCommand}
        disabled={disabled}
        key={scopeCommand?.name ?? "closed"}
        onApply={(next) => {
          if (!scopeCommand) return;
          setDraft({ ...draft, [scopeCommand.name]: next });
        }}
        onClose={() => setScopeCommand(null)}
        scopes={scopeCommand ? draft[scopeCommand.name] : undefined}
      />
    </div>
  );
}
