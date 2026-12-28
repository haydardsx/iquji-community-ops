import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { PropertyRow } from "./property-row";

describe("属性行", () => {
  it("呈现图标标签、等宽值与复制按钮", () => {
    const markup = renderToStaticMarkup(
      <PropertyRow
        copyValue="registry.example.com/demo/web:1.4.0"
        icon="container"
        label="镜像引用"
        mono
        value={<code>registry.example.com/demo/web:1.4.0</code>}
      />,
    );
    expect(markup).toContain("ops-property-row__label");
    expect(markup).toContain("镜像引用");
    expect(markup).toContain('data-mono="true"');
    expect(markup).toContain("ops-copy-button");
    expect(markup).toContain("复制镜像引用");
    expect(markup).toContain("registry.example.com/demo/web:1.4.0");
  });

  it("同一属性只生成一份完整提示和一个复制入口，保留旁边的状态", () => {
    const image = `registry.example.org/mail@sha256:${"1234567890abcdef".repeat(4)}`;
    const html = renderToStaticMarkup(
      <PropertyRow badge={<span>已同步</span>} copyValue={image} label="镜像" mono />,
    );
    expect(html).toContain("已同步");
    expect(html).toContain("registry.example.org/mail@sha256:12345…");
    expect(html).toContain(`role="tooltip">${image}</span>`);
    expect(html.split(image)).toHaveLength(2);
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toMatch(/ops-record-snippet__code.*?<\/code><button /);
  });

  it("没有复制值时不出复制按钮，并支持说明与徽章", () => {
    const markup = renderToStaticMarkup(
      <PropertyRow
        badge={<span>已同步</span>}
        description="由部署节点继承"
        label="拉取镜像源"
        value="registry.example.com"
      />,
    );
    expect(markup).not.toContain("ops-copy-button");
    expect(markup).toContain("已同步");
    expect(markup).toContain("由部署节点继承");
  });
});
