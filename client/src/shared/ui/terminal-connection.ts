import { createIqujiTerminalConnection } from "@iquji-community/web-terminal/transport";

export function connectTerminal(
  ticket: string,
  onClose: (event: CloseEvent) => void,
  onError: () => void,
) {
  // 一次性票据只随首帧发送。后续文本帧只更新终端尺寸，输入由传输层按二进制转发。
  return createIqujiTerminalConnection("/api/servers/terminal-stream", {
    initialize: ({ cols, rows }) => JSON.stringify({ ticket, cols, rows }),
    resize: ({ cols, rows }) => JSON.stringify({ cols, rows }),
    onClose,
    onError,
  });
}
