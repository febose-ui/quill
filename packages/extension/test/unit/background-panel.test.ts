// The panel can close while the page is still answering a command: posting to its
// dead port must neither throw nor surface as an unhandled rejection.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PANEL_PORT } from "../../src/shared/messages";

const flush = () => new Promise((r) => setTimeout(r, 0));
let connect: (port: unknown) => void;
const sendMessage = vi.fn();

beforeAll(async () => {
  const c = (globalThis as any).chrome;
  const on = () => ({ addListener: vi.fn() });
  c.runtime.onInstalled = on();
  c.runtime.onConnect = { addListener: (l: typeof connect) => { connect = l; } };
  c.commands.onCommand = on();
  c.tabs = { onRemoved: on(), onUpdated: on(), sendMessage };
  await import("../../src/background/index");
});

function closedPanel() {
  let onMessage!: (m: unknown) => void;
  const postMessage = vi.fn(() => { throw new Error("Attempting to use a disconnected port object"); });
  connect({
    name: PANEL_PORT, postMessage,
    onMessage: { addListener: (l: typeof onMessage) => { onMessage = l; } },
    onDisconnect: { addListener: vi.fn() },
  });
  return { postMessage, send: (m: unknown) => onMessage(m) };
}

describe("side panel port", () => {
  it.each([
    ["answers", () => Promise.resolve({ ok: true, data: { applied: 1 } })],
    ["fails", () => Promise.reject(new Error("Receiving end does not exist"))],
  ])("survives a panel that closed before the page %s", async (_name, reply) => {
    const rejections: unknown[] = [];
    const onRejection = (e: unknown) => { rejections.push(e); };
    process.on("unhandledRejection", onRejection);
    sendMessage.mockImplementation(reply);
    const p = closedPanel();
    expect(() => p.send({ type: "subscribe", tabId: 1 })).not.toThrow();
    p.send({ type: "command", tabId: 1, command: { kind: "recheck" }, requestId: 1 });
    await flush();
    await flush();
    process.off("unhandledRejection", onRejection);
    // Exactly one answer attempt: a failed post must not trigger a second one.
    expect(p.postMessage).toHaveBeenCalledTimes(2);
    expect(rejections).toEqual([]);
  });
});
