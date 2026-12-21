import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiPanel,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useNavigate } from "@tanstack/react-router";
import { useI18n } from "@/shared/i18n";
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

export function HomeCard({
  card,
  size,
  onMoveUp,
  onMoveDown,
}: {
  card: HomeCardModel;
  size: HomeCardSize;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const go = (target: HomeCardModel["target"] | undefined) => {
    if (!target) return;
    void navigate({ to: `/${target.page}` as never, search: target.search as never });
  };
  return (
    <IqujiPanel className={`ops-home-card ops-home-card--${size}`}>
      <div className="ops-home-card__header">
        <div className="ops-home-card__heading">
          <span className="ops-home-card__icon" aria-hidden="true">
            <IqujiIcon decorative name={card.icon} size={17} />
          </span>
          <div>
            <h2>{card.title}</h2>
            {card.description ? <p>{card.description}</p> : null}
          </div>
        </div>
        <IqujiBadge className="ops-home-card__status" tone={statusTone[card.status]}>
          {t(statusLabels[card.status])}
        </IqujiBadge>
      </div>
      {card.metric ? (
        <div className="ops-home-card__metric">
          <strong>{card.metric.value}</strong>
          <span>{card.metric.label}</span>
        </div>
      ) : null}
      {card.summary ? <p className="ops-home-card__summary">{card.summary}</p> : null}
      {card.items.length ? (
        <div className="ops-home-card__items">
          {card.items.map((entry) => (
            <IqujiButton
              key={entry.id}
              compact
              variant="ghost"
              className="ops-home-card__item"
              onClick={() => go(entry.target)}
              disabled={!entry.target}
            >
              <span>{entry.label}</span>
              {entry.secondary ? <small>{entry.secondary}</small> : null}
            </IqujiButton>
          ))}
        </div>
      ) : (
        <p className="ops-home-card__empty">
          {card.status === "unavailable" ? t("home.pluginUnavailable") : t("home.noItems")}
        </p>
      )}
      <div className="ops-home-card__footer">
        {card.target ? (
          <IqujiButton compact variant="secondary" onClick={() => go(card.target)}>
            {t("home.viewAll")}
          </IqujiButton>
        ) : (
          <span />
        )}
        <div className="ops-home-card__move-actions">
          {onMoveUp ? (
            <IqujiIconButton
              compact
              variant="ghost"
              label={t("home.moveUp")}
              onClick={onMoveUp}
              icon={<IqujiIcon decorative name="arrow-up" size={14} />}
            />
          ) : null}
          {onMoveDown ? (
            <IqujiIconButton
              compact
              variant="ghost"
              label={t("home.moveDown")}
              onClick={onMoveDown}
              icon={<IqujiIcon decorative name="arrow-down" size={14} />}
            />
          ) : null}
        </div>
      </div>
    </IqujiPanel>
  );
}
