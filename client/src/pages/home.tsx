import {
  IqujiButton,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiPanel,
  IqujiSkeleton,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { HomeCard as HomeCardView } from "@/features/home/HomeCard";
import { HomeLayoutEditor } from "@/features/home/HomeLayoutEditor";
import { fetchAssetHomeCards, fetchExtensionHomeCards } from "@/features/home/home-card-registry";
import type { HomeCardSize, HomeLayout } from "@/features/home/home-card-types";
import {
  allowedHomeCardSizes,
  defaultHomeLayout,
  type HomeCardShape,
  keepInactivePreferences,
  normalizeHomeLayout,
  pendingHomeLayout,
  persistHomeLayout,
  readHomeLayout,
} from "@/features/home/home-layout";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { AdminPageFrame } from "@/shared/ui/admin-page-frame";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "@/shared/styles/ops-home.css";

const pluginShapeKey = ["home-card-shapes", "plugins"];

function HomeCardSkeleton() {
  return (
    <IqujiPanel className="ops-home-card" aria-hidden="true">
      <div className="ops-home-card__header">
        <IqujiSkeleton width={18} height={18} />
        <IqujiSkeleton width="38%" height={14} />
      </div>
      <IqujiSkeleton width="26%" height={28} />
      <IqujiSkeleton width="86%" height={12} />
      <IqujiSkeleton width="70%" height={12} />
      <IqujiSkeleton width="78%" height={12} />
    </IqujiPanel>
  );
}

export function HomePage() {
  const { t, locale } = useI18n();
  const [customizing, setCustomizing] = useState(false);
  const [preferences, setPreferences] = useState<unknown>(readHomeLayout);
  const assets = useQuery({
    queryKey: ["home-cards", locale, "assets"],
    queryFn: () => fetchAssetHomeCards(t),
    refetchInterval: 30_000,
  });
  const extensions = useQuery({
    queryKey: ["home-cards", locale, "plugins"],
    queryFn: () => fetchExtensionHomeCards(t),
    // 离开首页后实例授权可能变化，返回时重新读取，不复用旧业务摘要。
    gcTime: 0,
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const cards = useMemo(
    () => [...(assets.data ?? []), ...(extensions.data ?? [])],
    [assets.data, extensions.data],
  );
  // 两组数据分批到达时始终从完整偏好还原，避免慢插件丢失原来的位置和显示状态。
  const layout = useMemo(() => normalizeHomeLayout(preferences, cards), [preferences, cards]);
  const client = useQueryClient();
  // 返回首页只复用卡片的尺寸与顺序，插件内容始终重新鉴权读取。
  useEffect(() => {
    if (extensions.data) {
      client.setQueryData(
        pluginShapeKey,
        extensions.data.map(({ id, defaultSize, allowedSizes }) => ({
          id,
          defaultSize,
          allowedSizes,
        })),
      );
    }
  }, [client, extensions.data]);
  const pending = assets.isPending || extensions.isPending;
  const display = pending
    ? pendingHomeLayout(
        preferences,
        assets.isPending ? undefined : (assets.data ?? []),
        extensions.isPending
          ? client.getQueryData<HomeCardShape[]>(pluginShapeKey)
          : (extensions.data ?? []),
      )
    : layout;
  const byId = new Map(cards.map((card) => [card.id, card]));
  const visible = display.cards.filter((entry) => entry.visible);
  const updateLayout = (next: HomeLayout) => {
    const complete = keepInactivePreferences(next, preferences);
    setPreferences(complete);
    persistHomeLayout(complete);
  };
  const resetLayout = () => {
    if (cards.length) updateLayout(defaultHomeLayout(cards));
  };
  const setVisible = (id: string, visibleValue: boolean) =>
    updateLayout({
      ...layout,
      cards: layout.cards.map((entry) =>
        entry.id === id ? { ...entry, visible: visibleValue } : entry,
      ),
    });
  const setSize = (id: string, size: HomeCardSize) => {
    const card = cards.find((item) => item.id === id);
    if (!card || !allowedHomeCardSizes(card).includes(size)) return;
    updateLayout({
      ...layout,
      cards: layout.cards.map((entry) => (entry.id === id ? { ...entry, size } : entry)),
    });
  };
  const refresh = () => {
    void assets.refetch();
    void extensions.refetch();
  };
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
            run: (value: string) => setSize(entry.id, value as HomeCardSize),
          },
        ],
      ]),
    ),
  });

  return (
    <AdminPageFrame
      title={t(customizing ? "home.customizeTitle" : "home.title")}
      actions={
        <div className="ops-home-actions">
          {customizing ? (
            <>
              <IqujiIconButton
                compact
                disabled={!cards.length || assets.isPending || assets.isError}
                label={t("home.resetLayout")}
                onClick={resetLayout}
                data-ops-guide-control="home.resetLayout"
                icon={<IqujiIcon decorative name="rotate-ccw" size={16} />}
              />
              <IqujiButton
                compact
                variant="secondary"
                data-ops-guide-control="home.customize"
                iconStart={<IqujiIcon decorative name="check" size={15} />}
                onClick={() => setCustomizing(false)}
              >
                {t("home.finishCustomize")}
              </IqujiButton>
            </>
          ) : (
            <>
              <IqujiIconButton
                compact
                label={t("home.refresh")}
                onClick={refresh}
                disabled={assets.isFetching || extensions.isFetching}
                data-ops-guide-control="home.refresh"
                icon={<IqujiIcon decorative name="refresh" size={16} />}
              />
              <IqujiIconButton
                compact
                disabled={!cards.length || assets.isPending || assets.isError}
                label={t("home.customize")}
                onClick={() => setCustomizing(true)}
                data-ops-guide-control="home.customize"
                icon={<IqujiIcon decorative name="sliders-horizontal" size={16} />}
              />
            </>
          )}
        </div>
      }
    >
      {assets.isError ? (
        <RequestErrorNotice title={t("home.title")} message={String(assets.error)} />
      ) : null}
      {customizing ? (
        <HomeLayoutEditor
          cards={cards}
          layout={layout}
          onChange={updateLayout}
          onSize={setSize}
          onVisible={setVisible}
          onFinish={() => setCustomizing(false)}
        />
      ) : !pending && !assets.isError && !visible.length ? (
        <IqujiEmptyState
          title={t("home.emptyTitle")}
          body={t("home.emptyBody")}
          action={
            <IqujiButton onClick={() => setCustomizing(true)}>{t("home.customize")}</IqujiButton>
          }
        />
      ) : (
        <ul
          className="ops-home-grid"
          aria-busy={pending}
          aria-label={pending ? t("common.loading") : undefined}
        >
          {visible.map(({ id, size }) => {
            const card = byId.get(id);
            return (
              <li key={id} className={`ops-home-grid__item ops-home-grid__item--${size}`}>
                {card ? <HomeCardView card={card} size={size} /> : <HomeCardSkeleton />}
              </li>
            );
          })}
        </ul>
      )}
    </AdminPageFrame>
  );
}
