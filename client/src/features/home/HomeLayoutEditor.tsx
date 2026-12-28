import {
  IqujiButton,
  IqujiIconButton,
  IqujiSegmentedControl,
} from "@iquji-community/web-component";
import { type PointerEvent, useEffect, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import type { HomeCard, HomeCardSize, HomeLayout } from "./home-card-types";
import { allowedHomeCardSizes, moveHomeCard } from "./home-layout";

const sizeLabels = {
  small: "home.sizeSmall",
  medium: "home.sizeMedium",
  large: "home.sizeLarge",
} as const;

type Drag = {
  source: string;
  target: string;
  pointer: number;
  x: number;
  y: number;
  slots: Array<{ id: string; left: number; right: number; top: number; bottom: number }>;
};

function slotAt(event: PointerEvent<HTMLUListElement>, drag: Drag) {
  const grid = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - grid.left;
  const y = event.clientY - grid.top;
  if (x < 0 || x > grid.width || y < 0 || y > grid.height) return;
  const slot = drag.slots.find(
    ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom,
  );
  // 列间隙或重排后的留白沿用可见占位，移出网格则取消。
  return slot?.id ?? drag.target;
}

export function HomeLayoutEditor({
  cards,
  layout,
  onChange,
  onSize,
  onVisible,
  onFinish,
}: {
  cards: HomeCard[];
  layout: HomeLayout;
  onChange: (layout: HomeLayout) => void;
  onSize: (id: string, size: HomeCardSize) => void;
  onVisible: (id: string, visible: boolean) => void;
  onFinish: () => void;
}) {
  const { t, locale } = useI18n();
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = Boolean(drag);
  const byId = new Map(cards.map((card) => [card.id, card]));
  const preview = drag ? moveHomeCard(layout, drag.source, drag.target) : layout;
  const visible = preview.cards.filter((entry) => entry.visible && byId.has(entry.id));
  const hidden = layout.cards.filter((entry) => !entry.visible && byId.has(entry.id));

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (dragging) {
        setDrag(null);
        return;
      }
      const overlays = document.querySelectorAll(
        '[role="dialog"], [role="menu"], [role="listbox"]',
      );
      if (Array.from(overlays).some((overlay) => overlay.getClientRects().length)) return;
      onFinish();
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [dragging, onFinish]);

  function start(event: PointerEvent<HTMLUListElement>) {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    if (event.target.closest("button, .ops-home-edit-card__controls")) return;
    if (event.pointerType === "touch" && !event.target.closest(".ops-home-edit-card__heading"))
      return;
    const source = event.target.closest<HTMLElement>("[data-home-card]")?.dataset.homeCard;
    if (!source) return;
    // 按拖动前的槽位命中，避免不同宽度的卡片重排时，落点来回跳动。
    const grid = event.currentTarget;
    const { left, top } = grid.getBoundingClientRect();
    const slots = Array.from(grid.querySelectorAll<HTMLElement>("[data-home-card]"), (item) => {
      const rect = item.getBoundingClientRect();
      return {
        id: item.dataset.homeCard ?? "",
        left: rect.left - left,
        right: rect.right - left,
        top: rect.top - top,
        bottom: rect.bottom - top,
      };
    });
    grid.setPointerCapture(event.pointerId);
    setDrag({
      source,
      target: source,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      slots,
    });
  }

  return (
    <>
      <div className="ops-home-edit-hint">
        {visible.length ? <span>{t("home.customizeDesc")}</span> : null}
        {hidden.length ? (
          <div className="ops-home-hidden">
            {t("home.hiddenCards")}
            {hidden.map(({ id }) => (
              <IqujiButton
                compact
                variant="ghost"
                key={id}
                iconStart={<OpsIcon decorative name="plus" size={14} />}
                data-ops-guide-control={`home.card.${id}.visible`}
                onClick={() => onVisible(id, true)}
                aria-label={`${t("home.showCard")} ${byId.get(id)?.title}`}
              >
                {byId.get(id)?.title}
              </IqujiButton>
            ))}
          </div>
        ) : null}
      </div>
      <ul
        className="ops-home-grid ops-home-grid--editing"
        onPointerDown={start}
        onPointerMove={(event) => {
          if (!drag || event.pointerId !== drag.pointer) return;
          const target = slotAt(event, drag) ?? drag.source;
          setDrag({ ...drag, target, x: event.clientX, y: event.clientY });
        }}
        onPointerUp={(event) => {
          if (!drag || event.pointerId !== drag.pointer) return;
          const target = slotAt(event, drag);
          if (target && target !== drag.source) onChange(moveHomeCard(layout, drag.source, target));
          setDrag(null);
        }}
        onLostPointerCapture={(event) => {
          if (drag?.pointer === event.pointerId) setDrag(null);
        }}
      >
        {visible.map(({ id, size }, index) => {
          const card = byId.get(id);
          if (!card) return null;
          const sizes = allowedHomeCardSizes(card);
          return (
            <li
              className={`ops-home-grid__item ops-home-grid__item--${size}`}
              key={id}
              data-home-card={id}
            >
              {drag?.source === id ? (
                <div className="ops-home-drop-placeholder" aria-hidden="true" />
              ) : (
                <fieldset className="ops-home-edit-card" aria-label={card.title}>
                  <div className="ops-home-edit-card__heading">
                    <OpsIcon decorative name="menu" size={15} />
                    <strong title={card.title}>{card.title}</strong>
                    <IqujiIconButton
                      compact
                      label={`${t("home.hideCard")} ${card.title}`}
                      data-ops-guide-control={`home.card.${id}.visible`}
                      onClick={() => onVisible(id, false)}
                      icon={<OpsIcon decorative name="eye-off" size={15} />}
                    />
                  </div>
                  <div className="ops-home-edit-card__controls">
                    {sizes.length === 1 ? (
                      <span>{t("home.fixedSize", { size: t(sizeLabels[size]) })}</span>
                    ) : (
                      <div data-ops-guide-control={`home.card.${id}.size`}>
                        <IqujiSegmentedControl<HomeCardSize>
                          label={t("home.cardSize", { title: card.title })}
                          value={size}
                          options={sizes.map((value) => {
                            const label = t(sizeLabels[value]);
                            return {
                              value,
                              label:
                                locale === "en-US" ? <span title={label}>{label[0]}</span> : label,
                            };
                          })}
                          onChange={(value) => onSize(id, value)}
                        />
                      </div>
                    )}
                    <IqujiIconButton
                      compact
                      label={`${t("home.moveUp")} ${card.title}`}
                      disabled={index === 0}
                      onClick={() => onChange(moveHomeCard(layout, id, visible[index - 1].id))}
                      icon={<OpsIcon decorative name="arrow-up" size={15} />}
                    />
                    <IqujiIconButton
                      compact
                      label={`${t("home.moveDown")} ${card.title}`}
                      disabled={index === visible.length - 1}
                      onClick={() => onChange(moveHomeCard(layout, id, visible[index + 1].id))}
                      icon={<OpsIcon decorative name="arrow-down" size={15} />}
                    />
                  </div>
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
      {drag ? (
        <span
          className="ops-home-drag-label"
          aria-hidden="true"
          style={{ left: drag.x, top: drag.y }}
        >
          {byId.get(drag.source)?.title}
        </span>
      ) : null}
    </>
  );
}
