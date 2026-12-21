import type { ReactNode } from "react";
import { renderToStaticMarkup as renderMarkup } from "react-dom/server";
import { type IqujiLocale, IqujiLocaleProvider, opsCatalogs } from "@/shared/i18n";

/** 静态界面测试使用正式词典上下文，与应用的语言配置保持一致。 */
export function renderToStaticMarkup(children: ReactNode, locale: IqujiLocale = "zh-CN") {
  return renderMarkup(
    <IqujiLocaleProvider catalogs={opsCatalogs} initialLocale={locale}>
      {children}
    </IqujiLocaleProvider>,
  );
}
