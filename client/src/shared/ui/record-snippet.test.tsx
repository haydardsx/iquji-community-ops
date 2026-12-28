import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { RecordSnippet } from "./record-snippet";

describe("RecordSnippet", () => {
  it("无值时显示空态破折号", () => {
    const markup = renderToStaticMarkup(<RecordSnippet value="" />);
    expect(markup).toContain("—");
  });

  it("长哈希保留首尾，提示显示完整值，按钮说明复制目标", () => {
    const hash = "task_0123456789abcdef0123456789abcdef";
    const markup = renderToStaticMarkup(<RecordSnippet label="任务 ID" value={hash} />);
    expect(markup).toContain("<span>task_012345678…</span><span>cdef</span>");
    expect(markup).toContain(hash);
    expect(markup).toContain("复制任务 ID");
  });

  it("窄列的镜像摘要优先显示仓库中的镜像名和摘要末尾", () => {
    const image = `registry.example.org/team/mail@sha256:${"1234567890abcdef".repeat(4)}`;
    const html = renderToStaticMarkup(<RecordSnippet inline label="镜像" value={image} />);
    expect(html).toContain("mail@sha256:123456…");
    expect(html).toContain("abcdef</span>");
    expect(html).toContain(`role="tooltip">${image}</span>`);
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('aria-label="复制镜像"');
  });

  it("短行内值按需提供复制，不重复显示提示或按钮", () => {
    const plain = renderToStaticMarkup(<RecordSnippet inline value="main" />);
    expect(plain).not.toContain("<button");
    expect(plain).not.toContain('role="tooltip"');
    const copy = renderToStaticMarkup(<RecordSnippet inline alwaysCopy value="main" />);
    expect(copy.match(/<button\b/g)).toHaveLength(1);
    expect(copy.match(/role="tooltip"/g)).toHaveLength(1);
  });

  it("显式掩码同时用于可见值和提示，不把原文写入标记", () => {
    const html = renderToStaticMarkup(
      <RecordSnippet value="example-only-value" displayValue="•••• 1234" />,
    );
    expect(html).toContain('role="tooltip">•••• 1234<');
    expect(html).not.toContain("example-only-value");
  });
});
