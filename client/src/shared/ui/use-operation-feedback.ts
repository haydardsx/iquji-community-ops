import { useIqujiNotification } from "@iquji-community/web-component";
import { useCallback, useEffect, useId, useRef } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";

export function useOperationNotice(title?: string, tone: "info" | "success" = "success") {
  const notification = useIqujiNotification();
  const { t } = useI18n();
  const effectiveTitle = title ?? t("common.opCompleted");

  return useCallback(
    (message: string | null) => {
      if (message) notification.open({ title: effectiveTitle, description: message, tone });
    },
    [notification, effectiveTitle, tone],
  );
}

export function useOperationError(error: unknown, title: string) {
  const notification = useIqujiNotification();
  const { t } = useI18n();
  const key = `operation-error-${useId()}`;
  const shown = useRef<unknown>(null);
  useEffect(() => {
    if (!error) {
      shown.current = null;
      notification.close(key);
      return;
    }
    if (shown.current === error) return;
    shown.current = error;
    notification.open({
      key,
      title,
      description: errorMessage(error, t),
      tone: "danger",
      duration: 0,
    });
  }, [error, key, title, notification, t]);
}
