import {
  IqujiIcon as CommunityIcon,
  type IqujiIconName,
  type IqujiIconProps,
} from "@iquji-community/web-icons";

export type { IqujiIconName };

/** 使用 Community 图标出口，并统一为更轻的 Ops 线宽与尺寸。 */
export function OpsIcon({ size = 16, strokeWidth = 1.5, style, ...props }: IqujiIconProps) {
  return (
    <CommunityIcon
      {...props}
      size={size}
      strokeWidth={strokeWidth}
      style={{ width: size, height: size, ...style }}
    />
  );
}
