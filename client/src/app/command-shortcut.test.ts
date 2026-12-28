import { describe, expect, it } from "vitest";
import { commandShortcutLabel, isCommandShortcut } from "./command-shortcut";

describe("命令面板快捷键", () => {
  it("接受 ⌘K 与 Ctrl+K", () => {
    expect(isCommandShortcut({ key: "k", metaKey: true })).toBe(true);
    expect(isCommandShortcut({ key: "K", ctrlKey: true })).toBe(true);
  });

  it("忽略无修饰键、Alt 组合与输入法组合态", () => {
    expect(isCommandShortcut({ key: "k" })).toBe(false);
    expect(isCommandShortcut({ key: "k", metaKey: true, altKey: true })).toBe(false);
    expect(isCommandShortcut({ key: "k", metaKey: true, isComposing: true })).toBe(false);
    expect(isCommandShortcut({ key: "j", metaKey: true })).toBe(false);
  });

  it("按平台显示按键提示", () => {
    expect(commandShortcutLabel("MacIntel")).toBe("⌘K");
    expect(commandShortcutLabel("Win32")).toBe("Ctrl K");
    expect(commandShortcutLabel("")).toBe("Ctrl K");
  });
});
