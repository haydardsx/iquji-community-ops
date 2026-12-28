import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { ResourceUsage } from "./ResourceUsage";

describe("资源使用率", () => {
  it.each([
    [0, "success"],
    [70, "warning"],
    [85, "danger"],
  ] as const)("用共享进度条显示 %i%% 和对应状态", (value, tone) => {
    const html = renderToStaticMarkup(<ResourceUsage label="CPU" value={value} />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="CPU"');
    expect(html).toContain(`aria-valuenow="${value}"`);
    expect(html).toContain(`data-tone="${tone}"`);
    expect(html).toContain(`${value}%`);
  });
  it.each([undefined, null, Number.NaN])("未取得有效采样时不显示进度条 %s", (value) => {
    const html = renderToStaticMarkup(<ResourceUsage label="CPU" value={value} />);
    expect(html).toContain("CPU —");
    expect(html).not.toContain('role="progressbar"');
  });
});
