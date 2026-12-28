import { IqujiIconButton } from "@iquji-community/web-component";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import "./copy-button.css";

/** 复制只读值，不触发行内导航，反馈仅作用于当前按钮。 */
export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [feedback, setFeedback] = useState<"copied" | "failed">();
  const attempt = useRef(0);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 1500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    const current = ++attempt.current;
    setFeedback(undefined);
    try {
      await navigator.clipboard.writeText(value);
      if (current === attempt.current) setFeedback("copied");
    } catch {
      if (current === attempt.current) setFeedback("failed");
    }
  }

  const action = label ? t("common.copyTarget", { target: label }) : t("common.copyContent");
  return (
    <IqujiIconButton
      className={["ops-copy-button", feedback && `is-${feedback}`, className]
        .filter(Boolean)
        .join(" ")}
      compact
      icon={
        <IqujiIcon
          decorative
          name={feedback === "copied" ? "check" : feedback === "failed" ? "close" : "copy"}
          size={12}
        />
      }
      label={
        feedback === "copied"
          ? t("common.copied")
          : feedback === "failed"
            ? t("common.copyFailed")
            : action
      }
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        void copy();
      }}
      variant="ghost"
    />
  );
}
