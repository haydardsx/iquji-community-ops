import { type Dispatch, type SetStateAction, useCallback, useState } from "react";

// 仅保存在当前窗口内，供安装环境后返回原部署时恢复。保存或放弃编辑时整组移除。
const drafts = new Map<string, Map<string, unknown>>();

export function clearDeploymentDraft(deploymentId: string, field?: string) {
  if (field) drafts.get(deploymentId)?.delete(field);
  else drafts.delete(deploymentId);
}

export function useDeploymentDraft<T>(
  deploymentId: string,
  field: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const entry = drafts.get(deploymentId);
    return entry?.has(field) ? (entry.get(field) as T) : initial;
  });
  const update = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      setValue((previous) => {
        const resolved = typeof next === "function" ? (next as (current: T) => T)(previous) : next;
        const fields = drafts.get(deploymentId) ?? new Map<string, unknown>();
        fields.set(field, resolved);
        drafts.set(deploymentId, fields);
        return resolved;
      });
    },
    [deploymentId, field],
  );
  return [value, update];
}
