import { type RefObject, useEffect, useRef } from "react";
import type { OperationRun } from "@/contracts/types";
import { useOperationActivity } from "./activity";
import { isFinishedOperation } from "./log-api";

/** 调用方须先读取此操作版本，再读取并展示对应日志。 */
export function useOperationLogRead(
  run: OperationRun | undefined,
  displayed: boolean,
  readRevision: number,
  body: RefObject<HTMLElement | null>,
) {
  const { markRead } = useOperationActivity();
  const acknowledged = useRef(new Set<string>());
  useEffect(() => {
    // 正文刷新提供新的确认机会；成功确认过的同一终态版本仍会去重。
    void readRevision;
    if (!displayed || !run || !isFinishedOperation(run.status)) return;
    const key = `${run.id}:${run.status}:${run.updatedAt}`;
    if (acknowledged.current.has(key)) return;
    let frame = 0;
    const confirm = () => {
      const element = body.current;
      if (
        document.visibilityState !== "visible" ||
        !element?.isConnected ||
        element.closest('[aria-hidden="true"], [inert], [hidden]') ||
        acknowledged.current.has(key)
      )
        return;
      acknowledged.current.add(key);
      void markRead(run.id, run.updatedAt, run.status).catch(() =>
        acknowledged.current.delete(key),
      );
    };
    // 等待弹层完成前景切换，不能把被其它抽屉隐藏的日志当成已展示。
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(confirm);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-hidden", "inert", "hidden"],
    });
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [run, displayed, markRead, readRevision, body]);
}
