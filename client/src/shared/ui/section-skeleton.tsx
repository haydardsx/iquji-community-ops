import { IqujiSkeleton } from "@iquji-community/web-component";
import "./section-skeleton.css";

/** 只替换首次读取的局部内容，已有数据的后台刷新保留原界面。 */
export function SectionSkeleton({
  label,
  rows = 3,
  columns = 1,
}: {
  label: string;
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="ops-section-skeleton" role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, row) => (
        <div
          className="ops-section-skeleton__row"
          // biome-ignore lint/suspicious/noArrayIndexKey: 骨架占位位置固定，不承载可变业务记录。
          key={row}
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, column) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 骨架列没有状态或重排操作。
            <IqujiSkeleton key={column} height={14} width={`${72 - ((row + column) % 3) * 12}%`} />
          ))}
        </div>
      ))}
    </div>
  );
}
