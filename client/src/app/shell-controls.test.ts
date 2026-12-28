import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CommandTrigger } from "./command-palette";
import { shellControls } from "./shell-controls";

describe("Shell automation controls", () => {
  it("exposes command palette state and can open it without changing route permissions", () => {
    let opened = false;
    const controls = shellControls(false, () => {
      opened = true;
    });

    expect(controls["command.open"].value).toBe("false");
    controls["command.open"].run("");
    expect(opened).toBe(true);
  });

  it("keeps the command palette entry available to guide-only location", () => {
    const markup = renderToStaticMarkup(
      createElement(CommandTrigger, { label: "搜索", onOpen: () => undefined }),
    );

    expect(markup).toContain('data-ops-guide-control="shell.command.open"');
    expect(markup).toContain('aria-keyshortcuts="Meta+K Control+K"');
  });
});
