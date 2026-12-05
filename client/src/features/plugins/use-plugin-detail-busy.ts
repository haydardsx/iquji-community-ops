import { useEffect, useRef } from "react";

/** 只报告忙碌状态的变化，父级重建回调不会触发反复清空和设定。 */
export function usePluginDetailBusy(busy: boolean, onBusyChange?: (busy: boolean) => void) {
  const notify = useRef(onBusyChange);
  useEffect(() => {
    notify.current = onBusyChange;
  }, [onBusyChange]);
  useEffect(() => {
    notify.current?.(busy);
  }, [busy]);
  useEffect(() => () => notify.current?.(false), []);
}
