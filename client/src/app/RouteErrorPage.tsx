import { IqujiButton, IqujiButtonLink } from "@iquji-community/web-component";
import { workspacePages } from "@/contracts/pages";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";

// 使用完整页面导航，使外壳或路由模块加载失败时仍可恢复。
export function RouteErrorPage() {
  const { t } = useI18n();
  return (
    <section className="ops-route-error" aria-labelledby="ops-route-error-title">
      <div className="ops-route-error__card" role="alert">
        <span className="ops-route-error__icon">
          <IqujiIcon decorative name="file-search" size={32} />
        </span>
        <p className="ops-route-error__eyebrow">iQuji Ops</p>
        <h1 id="ops-route-error-title">{t("pageError.title")}</h1>
        <p className="ops-route-error__description">{t("pageError.description")}</p>
        <div className="ops-route-error__actions">
          <IqujiButton
            data-ops-guide-action="page-error.retry"
            iconStart={<IqujiIcon decorative name="refresh" />}
            onClick={() => window.location.reload()}
          >
            {t("pageError.retry")}
          </IqujiButton>
          <IqujiButtonLink
            data-ops-guide-action="page-error.home"
            href={workspacePages.home.path}
            variant="secondary"
            iconStart={<IqujiIcon decorative name="home" />}
          >
            {t("pageError.home")}
          </IqujiButtonLink>
        </div>
        <div className="ops-route-error__support">
          <p>{t("pageError.support")}</p>
          <p>
            {t("pageError.code")} <code>UI_PAGE_UNAVAILABLE</code>
          </p>
        </div>
      </div>
    </section>
  );
}
