import { IqujiDialog, type IqujiDialogProps } from "@iquji-community/web-component";

/**
 * Ops 普通表单弹窗适配器。
 * 只提供统一样式钩子，所有尺寸、布局和业务属性继续由调用方决定。
 */
export type FormDialogProps = IqujiDialogProps;

export function FormDialog({ className, ...props }: FormDialogProps) {
  return (
    <IqujiDialog
      {...props}
      className={className ? `ops-form-dialog ${className}` : "ops-form-dialog"}
    />
  );
}
