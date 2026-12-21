import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { IqujiMotionProvider } from "@iquji-community/web-motion";
import { IqujiQueryProvider } from "@iquji-community/web-query";
import { IqujiThemeProvider } from "@iquji-community/web-theme";
import { RouterProvider } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { IqujiLocaleProvider, opsCatalogs, useI18n } from "@/shared/i18n";
import { OperationActivityProvider } from "@/shared/operations/activity";
import { OperationTrackerProvider } from "@/shared/operations/operation-tracker";
import { RequestErrorProvider } from "@/shared/ui/request-error-notice";
import { router } from "./router";
import { opsTheme } from "./theme";
import { WorkspaceInteractions } from "./WorkspaceInteractions";

function LocalizedNotificationProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <IqujiNotificationProvider closeLabel={t("common.closeNotification")} placement="topRight">
      <OperationActivityProvider>
        <OperationTrackerProvider>
          <RequestErrorProvider>{children}</RequestErrorProvider>
        </OperationTrackerProvider>
      </OperationActivityProvider>
    </IqujiNotificationProvider>
  );
}

export function App() {
  return (
    <IqujiThemeProvider {...opsTheme}>
      <IqujiLocaleProvider
        catalogs={opsCatalogs}
        detectBrowser
        fallbackLocale="zh-CN"
        syncDocumentLanguage
        storageKey="iquops.language"
      >
        <IqujiQueryProvider>
          <IqujiMotionProvider>
            <IqujiOverlayProvider>
              <LocalizedNotificationProvider>
                <WorkspaceInteractions />
                <RouterProvider router={router} />
              </LocalizedNotificationProvider>
            </IqujiOverlayProvider>
          </IqujiMotionProvider>
        </IqujiQueryProvider>
      </IqujiLocaleProvider>
    </IqujiThemeProvider>
  );
}
