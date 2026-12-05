import { useIqujiNotification } from "@iquji-community/web-component";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useI18n } from "@/shared/i18n";

type Notice = { title: string; message: string };
type Register = (id: string, notice: Notice) => () => void;
const RequestErrors = createContext<Register>(() => () => undefined);

// 请求失败统一出现在固定通知区；相同错误的多个消费者只占一条。
export function RequestErrorProvider({ children }: { children: ReactNode }) {
  const notification = useIqujiNotification();
  const { t } = useI18n();
  const [notices, setNotices] = useState<Record<string, Notice>>({});
  const dismissed = useRef(new Set<string>());
  const register = useCallback<Register>((id, notice) => {
    setNotices((current) => ({ ...current, [id]: notice }));
    return () => {
      setNotices((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    };
  }, []);
  const distinct = useMemo(
    () => [...new Map(Object.values(notices).map((notice) => [notice.message, notice])).values()],
    [notices],
  );
  useEffect(() => {
    const active = new Set(distinct.map((notice) => notice.message));
    for (const message of dismissed.current) {
      if (!active.has(message)) dismissed.current.delete(message);
    }
    const visible = distinct.filter((notice) => !dismissed.current.has(notice.message));
    if (!visible.length) {
      notification.close("request-errors");
      return;
    }
    notification.open({
      key: "request-errors",
      title: visible.length === 1 ? visible[0].title : t("common.requestFailed"),
      description: (
        <span className="ops-stack">
          {visible.map((notice) => (
            <span key={notice.message}>{notice.message}</span>
          ))}
        </span>
      ),
      tone: "danger",
      duration: 0,
      onClose: () => {
        for (const notice of visible) dismissed.current.add(notice.message);
      },
    });
  }, [distinct, notification, t]);
  useEffect(() => () => notification.close("request-errors"), [notification]);
  return <RequestErrors.Provider value={register}>{children}</RequestErrors.Provider>;
}

export function RequestErrorNotice({ title, message }: Notice) {
  const register = useContext(RequestErrors);
  const id = useId();
  useEffect(() => register(id, { title, message }), [id, title, message, register]);
  return null;
}
