import { IqujiInput } from "@iquji-community/web-component";
import { IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import type { ReactNode } from "react";
import "./asset-list-content.css";

/** 列表的标题、结果数量、搜索与操作共用页头，窄屏按可用宽度换行。 */
export function AssetListContent({
  title,
  count,
  search,
  placeholder,
  searchHint,
  onSearch,
  actions,
  children,
}: {
  title: string;
  count?: string;
  search: string;
  placeholder: string;
  searchHint?: string;
  onSearch: (value: string) => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <IqujiSettingsContent
      className="ops-asset-list"
      title={
        <>
          {title}
          {count ? <small>{count}</small> : null}
        </>
      }
      actions={
        <>
          <div className="ops-asset-list__search">
            <IqujiInput
              type="search"
              aria-label={placeholder}
              title={searchHint}
              placeholder={placeholder}
              value={search}
              onChange={(event) => onSearch(event.currentTarget.value)}
            />
          </div>
          <div className="ops-asset-list__actions">{actions}</div>
        </>
      }
    >
      {children}
    </IqujiSettingsContent>
  );
}
