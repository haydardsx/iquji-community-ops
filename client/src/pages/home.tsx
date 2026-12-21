import {
  IqujiButton,
  IqujiDrawer,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { HomeCard as HomeCardView } from "@/features/home/HomeCard";
import { fetchHomeCards } from "@/features/home/home-card-registry";
import type { HomeCard, HomeCardSize, HomeLayout } from "@/features/home/home-card-types";
import {
  defaultHomeLayout,
  normalizeHomeLayout,
  persistHomeLayout,
  readHomeLayout,
} from "@/features/home/home-layout";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { AdminPageFrame } from "@/shared/ui/admin-page-frame";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "@/shared/styles/ops-home.css";

const sizes: HomeCardSize[] = ["small", "medium", "large"];
const sizeLabels = {
  small: "home.sizeSmall",
  medium: "home.sizeMedium",
  large: "home.sizeLarge",
} as const;

function orderedCards(cards: HomeCard[], layout: HomeLayout) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  return layout.cards.flatMap((entry) => {
    const card = byId.get(entry.id);
    return card && entry.visible ? [{ card, size: entry.size, entry }] : [];
  });
}

export function HomePage() {
  const { t, locale } = useI18n();
  const [customizing, setCustomizing] = useState(false);
  const [layout, setLayout] = useState<HomeLayout>(() => ({ version: 1, cards: [] }));
  const cardsQuery = useQuery({
    queryKey: ["home-cards", locale],
    queryFn: () => fetchHomeCards(t),
    refetchInterval: 30_000,
  });
  const cards = cardsQuery.data ?? [];

  useEffect(() => {
    if (!cards.length) return;
    setLayout((previous) => {
      const normalized = normalizeHomeLayout(
        previous.cards.length ? previous : readHomeLayout(),
        cards,
      );
      return JSON.stringify(normalized) === JSON.stringify(previous) ? previous : normalized;
    });
  }, [cards]);

  const visible = useMemo(() => orderedCards(cards, layout), [cards, layout]);
  const updateLayout = (next: HomeLayout) => {
    setLayout(next);
    persistHomeLayout(next);
  };
  const resetLayout = () => updateLayout(defaultHomeLayout(cards));
  const move = (id: string, offset: -1 | 1) => {
    const index = layout.cards.findIndex((entry) => entry.id === id);
    const nextIndex = index + offset;
    if (index < 0 || nextIndex < 0 || nextIndex >= layout.cards.length) return;
    const cardsNext = [...layout.cards];
    [cardsNext[index], cardsNext[nextIndex]] = [cardsNext[nextIndex], cardsNext[index]];
    updateLayout({ ...layout, cards: cardsNext });
  };
  const setVisible = (id: string, visibleValue: boolean) =>
    updateLayout({
      ...layout,
      cards: layout.cards.map((entry) =>
        entry.id === id ? { ...entry, visible: visibleValue } : entry,
      ),
    });
  const setSize = (id: string, size: HomeCardSize) =>
    updateLayout({
      ...layout,
      cards: layout.cards.map((entry) => (entry.id === id ? { ...entry, size } : entry)),
    });
  const refresh = () => void cardsQuery.refetch();
  useAutomationScope("home", "", "home", undefined, {
    refresh: { run: refresh },
    resetLayout: { run: resetLayout },
    customize: { value: String(customizing), run: (value) => setCustomizing(value === "true") },
    ...Object.fromEntries(
      layout.cards.flatMap((entry) => [
        [
          `card.${entry.id}.visible`,
          {
            value: String(entry.visible),
            run: (value: string) => setVisible(entry.id, value === "true"),
          },
        ],
        [
          `card.${entry.id}.size`,
          {
            value: entry.size,
            run: (value: string) =>
              sizes.includes(value as HomeCardSize) && setSize(entry.id, value as HomeCardSize),
          },
        ],
      ]),
    ),
  });

  return (
    <AdminPageFrame
      title={t("home.title")}
      description={t("home.desc")}
      actions={
        <div className="ops-home-actions">
          <IqujiButton
            compact
            variant="secondary"
            onClick={refresh}
            loading={cardsQuery.isFetching}
            data-ops-guide-control="home.refresh"
          >
            <IqujiIcon decorative name="refresh" size={14} />
            {t("home.refresh")}
          </IqujiButton>
          <IqujiButton
            compact
            variant="secondary"
            onClick={() => setCustomizing(true)}
            data-ops-guide-control="home.customize"
          >
            <IqujiIcon decorative name="settings" size={14} />
            {t("home.customize")}
          </IqujiButton>
        </div>
      }
    >
      {cardsQuery.isError ? (
        <RequestErrorNotice title={t("home.title")} message={String(cardsQuery.error)} />
      ) : null}
      {cardsQuery.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {!cardsQuery.isPending && !visible.length ? (
        <IqujiEmptyState
          title={t("home.emptyTitle")}
          body={t("home.emptyBody")}
          action={
            <IqujiButton onClick={() => setCustomizing(true)}>{t("home.customize")}</IqujiButton>
          }
        />
      ) : (
        <div className="ops-home-grid">
          {visible.map(({ card, size }, index) => (
            <HomeCardView
              key={card.id}
              card={card}
              size={size}
              onMoveUp={index > 0 ? () => move(card.id, -1) : undefined}
              onMoveDown={index < visible.length - 1 ? () => move(card.id, 1) : undefined}
            />
          ))}
        </div>
      )}
      <IqujiDrawer
        open={customizing}
        onOpenChange={setCustomizing}
        title={t("home.customizeTitle")}
        description={t("home.customizeDesc")}
        closeLabel={t("home.closeCustomize")}
        width="min(460px, 94vw)"
      >
        <div className="ops-home-customize-list">
          {layout.cards.map((entry, index) => {
            const card = cards.find((item) => item.id === entry.id);
            if (!card) return null;
            return (
              <fieldset
                key={entry.id}
                className="ops-home-customize-row"
                aria-label={card.title}
                draggable
                onDragStart={(event) => event.dataTransfer.setData("text/plain", entry.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  const source = event.dataTransfer.getData("text/plain");
                  const sourceIndex = layout.cards.findIndex((item) => item.id === source);
                  if (sourceIndex < 0 || sourceIndex === index) return;
                  const next = [...layout.cards];
                  const [moved] = next.splice(sourceIndex, 1);
                  next.splice(index, 0, moved);
                  updateLayout({ ...layout, cards: next });
                }}
              >
                <IqujiIcon decorative name={card.icon} size={16} />
                <span className="ops-home-customize-row__title">{card.title}</span>
                <IqujiIconButton
                  compact
                  variant="ghost"
                  label={entry.visible ? t("home.hideCard") : t("home.showCard")}
                  onClick={() => setVisible(entry.id, !entry.visible)}
                  icon={<IqujiIcon decorative name={entry.visible ? "eye" : "eye-off"} size={15} />}
                />
                <IqujiSelect<HomeCardSize>
                  aria-label={card.title}
                  value={entry.size}
                  options={sizes.map((size) => ({ value: size, label: t(sizeLabels[size]) }))}
                  onValueChange={(value) => value && setSize(entry.id, value)}
                />
              </fieldset>
            );
          })}
          <IqujiButton variant="secondary" onClick={resetLayout}>
            {t("home.resetLayout")}
          </IqujiButton>
        </div>
      </IqujiDrawer>
    </AdminPageFrame>
  );
}
