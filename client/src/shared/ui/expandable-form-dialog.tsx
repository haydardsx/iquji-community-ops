import { IqujiDialog } from "@iquji-community/web-component";
import {
  IqujiFormDialog,
  type IqujiFormDialogProps,
} from "@iquji-community/web-component/patterns";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";

export type ExpandableFormDialogProps = Omit<
  IqujiFormDialogProps,
  "expanded" | "onExpandedChange" | "expandLabel" | "collapseLabel" | "closeLabel"
> & {
  closeLabel?: string;
  /** 只有能利用额外空间的分组表单、列表和编辑器才启用展开。 */
  expandable?: boolean;
  defaultExpanded?: boolean;
  /** 当未在子表单内挂载专属 ActionGuideCard 时，通过当前弹窗容器挂载指引卡片。 */
  guide?: boolean;
  children?: ReactNode;
};

/** 简单弹窗保持内容尺寸；可展开表单保留同一挂载与编辑状态。 */
export function ExpandableFormDialog({
  actions,
  children,
  closeLabel,
  expandable = false,
  defaultExpanded = false,
  guide = false,
  open,
  className,
  style,
  width = "520px",
  ...props
}: ExpandableFormDialogProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [guideContainer, setGuideContainer] = useState<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) setExpanded(defaultExpanded);
  }, [defaultExpanded, open]);

  const content = (
    <div className="ops-dialog-content" data-expanded={expandable && expanded ? "true" : undefined}>
      {guide ? <span hidden ref={setGuideContainer} /> : null}
      {guide && open && guideContainer ? <ActionGuideCard container={guideContainer} /> : null}
      {children}
    </div>
  );
  const dialogActions = actions ? <div className="ops-dialog-actions">{actions}</div> : undefined;

  if (!expandable) {
    return (
      <IqujiDialog
        {...props}
        className={className ? `ops-form-dialog ${className}` : "ops-form-dialog"}
        actions={dialogActions}
        closeLabel={closeLabel ?? t("common.close")}
        open={open}
        style={style}
        width={width}
      >
        {content}
      </IqujiDialog>
    );
  }

  return (
    <IqujiFormDialog
      {...props}
      className={className ? `ops-form-dialog ${className}` : "ops-form-dialog"}
      actions={dialogActions}
      closeLabel={closeLabel ?? t("common.close")}
      collapseLabel={t("common.collapseDialog")}
      expanded={expanded}
      expandLabel={t("common.expandDialog")}
      onExpandedChange={setExpanded}
      open={open}
      style={{
        ...style,
        height: "auto",
        maxHeight: "calc(100dvh - 64px)",
      }}
      width={width}
    >
      {content}
    </IqujiFormDialog>
  );
}
