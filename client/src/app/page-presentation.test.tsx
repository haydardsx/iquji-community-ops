import { expect, it } from "vitest";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { renderToStaticMarkup } from "@/test/render";
import { pagePresentation } from "./page-presentation";

it("插件和应用模板入口使用不同的图形", () => {
  const graphics = (page: "plugins" | "application-templates") =>
    renderToStaticMarkup(<OpsIcon decorative name={pagePresentation[page].icon} />)
      .replace(/^<svg[^>]*>/u, "")
      .replace(/<\/svg>$/u, "");
  const plugins = graphics("plugins");
  const templates = graphics("application-templates");
  expect(plugins).toBeTruthy();
  expect(templates).toBeTruthy();
  expect(plugins).not.toBe(templates);
});
