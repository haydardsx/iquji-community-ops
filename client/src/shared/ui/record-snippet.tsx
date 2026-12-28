import { IqujiTooltip } from "@iquji-community/web-component";
import { useEffect, useRef } from "react";
import { CopyButton } from "./copy-button";
import "./record-snippet.css";

export function isLongValue(value?: string, truncateLength = 24) {
  return (value?.length ?? 0) > truncateLength;
}

// 表格、抽屉等滚动容器会裁剪绝对定位的提示。沿用 Community 的提示及其无障碍关联，
// 在支持原生浮层的 WebView 中将它移到顶层，按可用空间避开窗口边缘。
function showValueTip(anchor: HTMLElement) {
  const tip = document.getElementById(anchor.getAttribute("aria-describedby") ?? "");
  if (!tip?.showPopover || !tip.isConnected) return;
  tip.popover = "manual";
  if (!tip.matches(":popover-open")) tip.showPopover();
  const rect = anchor.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  const center = rect.left + (rect.width - width) / 2;
  const gap = 8;
  const top = rect.top - height - gap;
  tip.style.left = `${Math.max(gap, Math.min(center, window.innerWidth - width - gap))}px`;
  tip.style.top = `${top >= gap ? top : Math.max(gap, Math.min(rect.bottom + gap, window.innerHeight - height - gap))}px`;

  const close = () => {
    if (tip.matches(":popover-open")) tip.hidePopover();
    window.removeEventListener("scroll", closeIfMoved, true);
    window.removeEventListener("resize", close);
    window.removeEventListener("keydown", dismiss);
  };
  // 抽屉自动滚动到目标后才派发滚动事件，锚点未移动时保留刚打开的提示。
  const closeIfMoved = () => {
    const current = anchor.getBoundingClientRect();
    if (current.top !== rect.top || current.left !== rect.left) close();
  };
  const dismiss = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };
  window.addEventListener("scroll", closeIfMoved, true);
  window.addEventListener("resize", close);
  window.addEventListener("keydown", dismiss);
  return close;
}

export function RecordSnippet({
  value,
  displayValue,
  label,
  className = "",
  inline = false,
  alwaysCopy = false,
  truncateLength = inline ? 24 : 18,
}: {
  value?: string;
  displayValue?: string;
  label?: string;
  className?: string;
  inline?: boolean;
  alwaysCopy?: boolean;
  truncateLength?: number;
}) {
  const close = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => close.current?.(), []);

  if (!value) return <span className="ops-muted ops-text-caption">—</span>;

  const visible = displayValue ?? value;
  const long = isLongValue(visible, truncateLength);
  const copyable = !inline || alwaysCopy || long;
  const tailLength = truncateLength >= 24 ? 6 : 4;
  const headLength = Math.max(4, truncateLength - tailLength);
  // 紧凑列优先保留镜像名，避免不同镜像都被简写成同一个仓库域名。
  const digest = "@sha256:";
  const image = visible.indexOf(digest);
  const start =
    image >= 0 && image + digest.length >= headLength ? visible.lastIndexOf("/", image) + 1 : 0;
  const head = visible.slice(start, start + headLength);
  const tail = visible.slice(-tailLength);
  const openTip = (anchor: HTMLElement) => {
    close.current?.();
    close.current = showValueTip(anchor);
  };

  const snippet = (
    <span
      className={className ? `ops-record-snippet ${className}` : "ops-record-snippet"}
      data-inline={inline || undefined}
      onFocusCapture={(event) => {
        if (event.target.matches(":focus-visible")) openTip(event.currentTarget);
      }}
      onBlurCapture={() => close.current?.()}
    >
      <code
        className="ops-record-snippet__code"
        onPointerEnter={(event) => {
          const anchor = event.currentTarget.parentElement;
          if (copyable && anchor) openTip(anchor);
        }}
        onPointerLeave={() => close.current?.()}
      >
        {long ? (
          <>
            <span>{head}…</span>
            <span>{tail}</span>
          </>
        ) : (
          visible
        )}
      </code>
      {copyable ? (
        <CopyButton
          key={value}
          className="ops-record-snippet__copy-btn"
          label={label}
          value={value}
        />
      ) : null}
    </span>
  );
  return copyable ? (
    <IqujiTooltip className="ops-record-snippet-tip" content={visible}>
      {snippet}
    </IqujiTooltip>
  ) : (
    snippet
  );
}
