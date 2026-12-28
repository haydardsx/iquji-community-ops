import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiPanel,
} from "@iquji-community/web-component";
import { useNavigate } from "@tanstack/react-router";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { isLongValue, RecordSnippet } from "@/shared/ui/record-snippet";
import { HomeCardVisualView } from "./HomeCardVisual";
import { HomeResources } from "./HomeResources";
import type { HomeCard as HomeCardModel, HomeCardSize, HomeCardStatus } from "./home-card-types";

const statusTone: Record<HomeCardStatus, "success" | "warning" | "danger" | "neutral"> = {
  ready: "success",
  warning: "warning",
  error: "danger",
  unavailable: "neutral",
};
const statusLabels = {
  ready: "home.statusReady",
  warning: "home.statusWarning",
  error: "home.statusError",
  unavailable: "home.statusUnavailable",
} as const;

function longIdentifier(value?: string) {
  return isLongValue(value) && /^[!-~]+$/.test(value ?? "");
}

export function HomeCard({ card, size }: { card: HomeCardModel; size: HomeCardSize }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const go = (target: HomeCardModel["target"] | undefined) => {
    if (!target) return;
    void navigate({ to: `/${target.page}` as never, search: target.search as never });
  };
  const resources = !card.visual && card.resources?.length ? card.resources : undefined;
  return (
    <IqujiPanel className={`ops-home-card ops-home-card--${size}`}>
      <div className="ops-home-card__header">
        <OpsIcon decorative name={card.icon} size={17} />
        <h2 title={card.title}>{card.title}</h2>
        <IqujiBadge tone={statusTone[card.status]}>{t(statusLabels[card.status])}</IqujiBadge>
        {card.target && !resources ? (
          <IqujiIconButton
            compact
            label={`${t("home.viewAll")} ${card.title}`}
            onClick={() => go(card.target)}
            icon={<OpsIcon decorative name="arrow-right" size={15} />}
          />
        ) : null}
      </div>
      {card.metric ? (
        <div className="ops-home-card__metric">
          {isLongValue(card.metric.value) ? (
            <RecordSnippet inline value={card.metric.value} label={card.metric.label} />
          ) : (
            <strong title={card.metric.value}>{card.metric.value}</strong>
          )}
          <span title={card.metric.label}>{card.metric.label}</span>
        </div>
      ) : null}
      {resources ? (
        <HomeResources servers={resources} pluginId={card.pluginId} />
      ) : (
        <>
          {card.visual ? <HomeCardVisualView visual={card.visual} /> : null}
          {card.items.length ? (
            <div className="ops-home-card__items">
              {card.items.map((entry) => {
                const technicalLabel = longIdentifier(entry.label);
                const technicalValue = longIdentifier(entry.secondary);
                const label = technicalLabel ? (
                  <RecordSnippet inline value={entry.label} label={card.title} />
                ) : (
                  <span title={entry.label}>{entry.label}</span>
                );
                const secondary = technicalValue ? (
                  <RecordSnippet inline value={entry.secondary} label={card.title} />
                ) : entry.secondary ? (
                  <small title={entry.secondary}>{entry.secondary}</small>
                ) : null;
                return (
                  <div className="ops-home-card__item" key={entry.id}>
                    {!entry.target || technicalLabel ? (
                      <>
                        {label}
                        {secondary}
                        {entry.target ? (
                          <IqujiIconButton
                            compact
                            label={`${t("home.viewAll")} ${entry.label}`}
                            onClick={() => go(entry.target)}
                            icon={<OpsIcon decorative name="arrow-right" size={14} />}
                          />
                        ) : null}
                      </>
                    ) : (
                      <>
                        <IqujiButton compact variant="ghost" onClick={() => go(entry.target)}>
                          {label}
                          {!technicalValue ? secondary : null}
                        </IqujiButton>
                        {technicalValue ? secondary : null}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="ops-home-card__empty">
              {card.summary ||
                (card.status === "unavailable" ? t("home.pluginUnavailable") : t("home.noItems"))}
            </p>
          )}
        </>
      )}
    </IqujiPanel>
  );
}
