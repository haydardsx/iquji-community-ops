export type CommandShortcutEvent = {
  altKey?: boolean;
  ctrlKey?: boolean;
  isComposing?: boolean;
  key: string;
  metaKey?: boolean;
};

function isMacLike(platform: string) {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** 命令面板统一使用 ⌘K / Ctrl+K，输入法组合态与 Alt 组合不触发。 */
export function isCommandShortcut(event: CommandShortcutEvent) {
  if (event.isComposing || event.altKey) return false;
  if (!event.metaKey && !event.ctrlKey) return false;
  return event.key.toLowerCase() === "k";
}

/** 命令胶囊上的按键提示，按平台显示 ⌘K 或 Ctrl K。 */
export function commandShortcutLabel(platform: string) {
  return isMacLike(platform) ? "⌘K" : "Ctrl K";
}

/** 当前运行平台的按键提示；服务端渲染或测试环境按非 Mac 处理。 */
export function currentCommandShortcutLabel() {
  const platform = typeof navigator === "undefined" ? "" : (navigator.platform ?? "");
  return commandShortcutLabel(platform);
}
