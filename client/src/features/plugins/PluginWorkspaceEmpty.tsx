import type { ReactNode } from "react";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";
import "./plugin-records.css";

/** 业务空态靠近工具栏，直接说明当前对象和下一步，不占满工作区。 */
export function PluginWorkspaceEmpty({
  icon,
  title,
  body,
  action,
}: {
  icon: IqujiIconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ops-plugin-records-empty">
      <span className="ops-plugin-records-empty__icon">
        <IqujiIcon decorative name={icon} size={22} />
      </span>
      <div className="ops-plugin-records-empty__copy">
        <h2>{title}</h2>
        {body ? <p>{body}</p> : null}
        {action ? <div className="ops-plugin-records-empty__action">{action}</div> : null}
      </div>
    </div>
  );
}
