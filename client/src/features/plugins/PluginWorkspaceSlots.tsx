import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

export const PluginWorkspaceSlots = createContext<{
  actions: HTMLDivElement | null;
  resources: HTMLDivElement | null;
} | null>(null);

// 插件业务持有自己的交互状态，侧栏只提供统一挂载位置。
export function PluginActionSlot({ children }: { children: ReactNode }) {
  const slots = useContext(PluginWorkspaceSlots);
  return slots?.actions ? createPortal(children, slots.actions) : null;
}
export function PluginResourceSlot({ children }: { children: ReactNode }) {
  const slots = useContext(PluginWorkspaceSlots);
  return slots?.resources ? createPortal(children, slots.resources) : null;
}
