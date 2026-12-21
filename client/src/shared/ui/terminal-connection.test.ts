import type { IqujiTerminalSize, IqujiTerminalSurface } from "@iquji-community/web-terminal";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectTerminal } from "./terminal-connection";

class TestSocket extends EventTarget {
  static OPEN = 1;
  static current: TestSocket;
  readyState = TestSocket.OPEN;
  send = vi.fn();
  close = vi.fn();
  constructor(readonly url: string) {
    super();
    TestSocket.current = this;
  }
}

function openTerminal() {
  vi.stubGlobal("location", new URL("https://ops.example.test/servers"));
  vi.stubGlobal("WebSocket", TestSocket);
  const onClose = vi.fn();
  const onError = vi.fn();
  const stopData = vi.fn();
  const stopResize = vi.fn();
  let resize: (size: IqujiTerminalSize) => void;
  let input: (data: Uint8Array) => void;
  const surface: IqujiTerminalSurface = {
    getSize: () => ({ cols: 80, rows: 24 }),
    onResize: (listener) => {
      resize = listener;
      return stopResize;
    },
    onData: (listener) => {
      input = listener;
      return stopData;
    },
    write: vi.fn(),
  };
  const disconnect = connectTerminal("sample-ticket", onClose, onError)(surface);
  const socket = TestSocket.current;
  socket.dispatchEvent(new Event("open"));
  return {
    socket,
    disconnect,
    onClose,
    onError,
    stopData,
    stopResize,
    resize: () => resize({ cols: 120, rows: 40 }),
    input: (data: Uint8Array) => input(data),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("共享终端与 Ops 的连接协议", () => {
  it("票据仅出现在首帧，尺寸和二进制输入分别转发", () => {
    const { socket, disconnect, resize, input, stopData, stopResize, onClose } = openTerminal();
    expect(socket.url).toBe("wss://ops.example.test/api/servers/terminal-stream");
    resize();
    const data = new Uint8Array([65, 13]);
    input(data);
    const frames = socket.send.mock.calls.map(([frame]) => frame);
    expect(frames).toHaveLength(3);
    expect(JSON.parse(frames[0])).toEqual({ ticket: "sample-ticket", cols: 80, rows: 24 });
    expect(JSON.parse(frames[1])).toEqual({ cols: 120, rows: 40 });
    expect(frames[2]).toEqual(data);
    disconnect();
    socket.dispatchEvent(new Event("close"));
    expect(socket.close).toHaveBeenCalledOnce();
    expect(stopData).toHaveBeenCalledOnce();
    expect(stopResize).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["close", "error"])("收到 %s 时释放监听并通知抽屉", (type) => {
    const { socket, onClose, onError, stopData, stopResize } = openTerminal();
    const event = new Event(type);
    socket.dispatchEvent(event);
    expect(type === "close" ? onClose : onError).toHaveBeenCalledWith(event);
    expect(stopData).toHaveBeenCalledOnce();
    expect(stopResize).toHaveBeenCalledOnce();
  });
});
