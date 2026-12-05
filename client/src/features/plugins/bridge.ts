import { z } from "zod";
import type { PluginFrontend } from "@/contracts/plugins";

const requestSchema = z
  .object({
    type: z.literal("iquops.plugin.invoke"),
    protocolVersion: z.literal(1),
    session: z.string(),
    instanceId: z.string(),
    requestId: z.string().min(1).max(100),
    action: z.string(),
    arguments: z.record(z.unknown()),
  })
  .strict();

// sandbox 生成不透明来源；来源窗口、会话随机数和实例必须同时匹配。
export function parsePluginMessage(
  event: Pick<MessageEvent, "source" | "origin" | "data">,
  source: Window | null,
  session: string,
  frontend: PluginFrontend,
) {
  if (!source || event.source !== source || event.origin !== "null") return null;
  const parsed = requestSchema.safeParse(event.data);
  if (
    !parsed.success ||
    parsed.data.session !== session ||
    parsed.data.instanceId !== frontend.instance.id
  )
    return null;
  const action = frontend.manifest.actions.find((item) => item.id === parsed.data.action);
  if (!action || !frontend.instance.permissions.includes(action.permission)) return null;
  return { ...parsed.data, declaration: action };
}

export function isolatedPluginDocument(html: string) {
  // 首条 CSP 不可被插件追加的 meta 放宽，且不允许导航父窗口、表单和网络连接。
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">${html}`;
}
