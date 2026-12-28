import { CopyButton } from "@/shared/ui/copy-button";

/** 指纹和脱敏摘要需要全文核验，提示只取允许展示的内容。 */
export function SecretCopySnippet({
  value,
  displayValue,
  label,
  className = "",
}: {
  value: string;
  displayValue?: string;
  label?: string;
  className?: string;
}) {
  const displayText = displayValue ?? value;
  return (
    <div className={`ops-secret-snippet ${className}`}>
      <code
        className="ops-secret-snippet__code"
        title={label ? `${label}：${displayText}` : displayText}
      >
        {displayText || "—"}
      </code>
      {value ? (
        <CopyButton className="ops-secret-snippet__copy-btn" label={label} value={value} />
      ) : null}
    </div>
  );
}
