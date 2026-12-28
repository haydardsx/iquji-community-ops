import { IqujiBadge, IqujiIconButton, IqujiProgressBar } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { type Client, type Command, policyDraft, summarizeDraft } from "./automation-permissions";
import "./mcp-client-cards.css";

type ClientActions = {
  onEdit: (client: Client) => void;
  onRevoke: (client: Client) => void;
};

type McpClientCardsProps = ClientActions & {
  clients: Client[];
  commands: Command[];
  binary?: string;
};

function McpClientCard({
  client,
  commands,
  onEdit,
  onRevoke,
}: ClientActions & { client: Client; commands: Command[] }) {
  const { t } = useI18n();
  const { granted, total, direct, guide } = summarizeDraft(policyDraft(client), commands);
  const status = !granted
    ? t("automation.notAuthorized")
    : !guide
      ? t("automation.authorized")
      : direct
        ? t("automation.mixedGrants")
        : t("automation.guideOnly");

  return (
    <article className="ops-mcp-card" aria-label={client.name}>
      <div className="ops-mcp-card__head">
        <span className="ops-mcp-card__avatar">
          <OpsIcon decorative name={guide ? "terminal" : "code"} size={19} strokeWidth={1.7} />
        </span>
        <div className="ops-mcp-card__identity">
          <div className="ops-mcp-card__title">
            <h3 title={client.name}>{client.name}</h3>
            <IqujiBadge
              className="ops-mcp-card__status"
              data-state={!granted ? "none" : guide ? "guide" : "direct"}
            >
              {status}
            </IqujiBadge>
          </div>
          <RecordSnippet inline alwaysCopy label={t("automation.clientId")} value={client.id} />
        </div>
        <div className="ops-mcp-card__actions">
          <IqujiIconButton
            className="ops-mcp-card__edit"
            compact
            variant="ghost"
            icon={<OpsIcon decorative name="pencil" size={15} strokeWidth={1.65} />}
            label={t("automation.configureClient")}
            onClick={() => onEdit(client)}
          />
          <IqujiIconButton
            className="ops-mcp-card__remove"
            compact
            variant="ghost"
            icon={<OpsIcon decorative name="trash" size={15} strokeWidth={1.65} />}
            label={t("automation.removeClient")}
            onClick={() => onRevoke(client)}
          />
        </div>
      </div>
      <div className="ops-mcp-card__permissions">
        {total ? (
          <>
            <IqujiProgressBar
              label={t("automation.authorizedTools")}
              value={granted}
              max={total}
              showValue
              formatValue={() => (
                <>
                  {granted}
                  <small>/ {total}</small>
                </>
              )}
            />
            <div className="ops-mcp-card__counts">
              <span data-mode="direct">{t("automation.directCount", { count: direct })}</span>
              <span data-mode="guide">{t("automation.guideCount", { count: guide })}</span>
            </div>
          </>
        ) : (
          t("automation.noPermissions")
        )}
      </div>
    </article>
  );
}

export function McpClientCards({
  clients,
  commands,
  binary,
  onEdit,
  onRevoke,
}: McpClientCardsProps) {
  const { t } = useI18n();
  const { total } = summarizeDraft({}, commands);
  return (
    <div className="ops-mcp-clients">
      <div className="ops-mcp-clients__grid">
        {clients.map((client) => (
          <McpClientCard
            key={client.id}
            client={client}
            commands={commands}
            onEdit={onEdit}
            onRevoke={onRevoke}
          />
        ))}
      </div>
      <div className="ops-mcp-clients__connection">
        <span className="ops-mcp-clients__label">
          {binary ? t("automation.mcpCommand") : t("automation.mcpTransport")}
        </span>
        {binary ? (
          <RecordSnippet
            inline
            alwaysCopy
            value={binary}
            label={t("automation.mcpCommand")}
            truncateLength={48}
          />
        ) : (
          <code>stdio</code>
        )}
        <span className="ops-mcp-clients__total">
          {t("automation.toolCount", { count: total })}
        </span>
      </div>
    </div>
  );
}
