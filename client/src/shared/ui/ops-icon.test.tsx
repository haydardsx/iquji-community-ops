import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { OpsIcon } from "./ops-icon";

describe("Ops 图标", () => {
  it("默认使用细线条和紧凑尺寸", () => {
    const markup = renderToStaticMarkup(<OpsIcon decorative name="home" />);
    expect(markup).toContain('width="16"');
    expect(markup).toContain('height="16"');
    expect(markup).toContain('stroke-width="1.5"');
  });

  it("保留显式尺寸和线宽设置", () => {
    const markup = renderToStaticMarkup(
      <OpsIcon decorative name="home" size={22} strokeWidth={1.25} />,
    );
    expect(markup).toContain('width="22"');
    expect(markup).toContain('height="22"');
    expect(markup).toContain('stroke-width="1.25"');
  });
});
