import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useBlocker } from "@tanstack/react-router";
import { useState } from "react";
import { useWorkspaceUnloadGuard } from "@/shared/desktop/workspace-interactions";
import { useI18n } from "@/shared/i18n";

type EditorLocation = { pathname: string; search: Record<string, unknown> };

/** 只切换日志不离开编辑对象；其余路由字段必须完全一致，继续保护未保存草稿。 */
export function isEntityEditorLogNavigation(current: EditorLocation, next: EditorLocation) {
  return (
    current.pathname === next.pathname &&
    current.search.operationId !== next.search.operationId &&
    [...new Set([...Object.keys(current.search), ...Object.keys(next.search)])].every(
      (key) => key === "operationId" || current.search[key] === next.search[key],
    )
  );
}

export function useEntityEditorGuard({
  open,
  allowLogNavigation = false,
  dirty,
  pending,
  onClose,
}: {
  open: boolean;
  allowLogNavigation?: boolean;
  dirty: boolean;
  pending: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [discard, setDiscard] = useState(false);
  const unloadGuard = useWorkspaceUnloadGuard(open && (dirty || pending));
  const blocker = useBlocker({
    withResolver: true,
    disabled: !open,
    enableBeforeUnload: unloadGuard,
    shouldBlockFn: ({ current, next }) =>
      open &&
      (dirty || pending) &&
      !(allowLogNavigation && isEntityEditorLogNavigation(current, next)),
  });
  const close = () => {
    if (pending) return;
    if (dirty) setDiscard(true);
    else onClose();
  };
  const confirmation = (
    <IqujiConfirmDialog
      open={discard || blocker.status === "blocked"}
      title={t("common.discardConfirmTitle")}
      confirmLabel={t("common.discardChanges")}
      cancelLabel={t("common.cancel")}
      closeLabel={t("common.close")}
      confirmDisabled={pending}
      onOpenChange={(next) => {
        if (!next) {
          setDiscard(false);
          if (blocker.status === "blocked") blocker.reset();
        }
      }}
      onConfirm={() => {
        setDiscard(false);
        if (blocker.status === "blocked") blocker.proceed();
        onClose();
      }}
    >
      {t("common.discardConfirmDesc")}
    </IqujiConfirmDialog>
  );
  return { close, confirmation };
}
