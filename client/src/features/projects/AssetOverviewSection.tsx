import { IqujiEmptyState, IqujiLoadingState, IqujiTag } from "@iquji-community/web-component";
import type { ReactNode } from "react";

/** 资产概览分区容器：采用 community-web 设置分区头部，让标题与下方卡片或表格自然分离。 */
export function AssetOverviewSection({
  title,
  count,
  description,
  actions,
  children,
}: {
  title: string;
  count?: number;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="iquji-settings-section" aria-label={title}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-asset-section__title">
            <span>{title}</span>
            {typeof count === "number" ? (
              <IqujiTag size="sm" tone="neutral">
                {count}
              </IqujiTag>
            ) : null}
          </h2>
          {description ? (
            <p className="iquji-settings-section__description">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="iquji-settings-section__actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** 资产概览详情卡片：复用 iquji-surface 表面样式承载双列只读字段。 */
export function AssetFactsCard({ children }: { children: ReactNode }) {
  return (
    <div className="iquji-surface ops-asset-card">
      <dl className="ops-asset-facts">{children}</dl>
    </div>
  );
}

/** 资产概览表格容器：有数据时直接渲染 IqujiDataTable，空态或首屏加载时包裹统一表面卡片。 */
export function AssetOverviewTableSlot({
  loading,
  loadingLabel,
  empty,
  emptyTitle,
  emptyBody,
  children,
}: {
  loading?: boolean;
  loadingLabel: string;
  empty: boolean;
  emptyTitle: string;
  emptyBody?: string;
  children: ReactNode;
}) {
  if (loading && empty) {
    return (
      <div className="iquji-surface ops-asset-empty-card">
        <IqujiLoadingState label={loadingLabel} />
      </div>
    );
  }
  if (empty) {
    return (
      <div className="iquji-surface ops-asset-empty-card">
        <IqujiEmptyState title={emptyTitle} body={emptyBody} />
      </div>
    );
  }
  return <>{children}</>;
}
