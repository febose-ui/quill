// callEngine timeout / offline / error branches. These were previously only
// reachable through slow end-to-end hangs; here each branch is deterministic
// under fake timers with a fetch stub that honours the abort signal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callEngine } from "../../src/background/engine";

type FetchSig = typeof fetch;

const hungFetch: FetchSig = ((_url: unknown, init?: RequestInit) => {
  const signal = init?.signal as AbortSignal;
  return new Promise((_resolve, reject) => {
    if (signal) signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  });
}) as unknown as FetchSig;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("callEngine timeouts and failures", () => {
  it("checkFast times out with the calm message and is NOT marked offline", async () => {
    vi.stubGlobal("fetch", hungFetch);
    try {
      const p = callEngine("http://127.0.0.1:1", { kind: "checkFast", body: { text: "hi", language: "en-US" } as never });
      // Resolve the pending timer chain without blocking the test.
      const settled = p.then((r) => r, (e) => e);
      await vi.advanceTimersByTimeAsync(6_100);
      const r = (await settled) as { ok: boolean; error: string; offline?: boolean };
      expect(r.ok).toBe(false);
      expect(r.error).toBe("The engine took too long to answer.");
      expect(r.offline).toBeFalsy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("health timing out IS marked offline (drives the calm offline state)", async () => {
    vi.stubGlobal("fetch", hungFetch);
    try {
      const p = callEngine("http://127.0.0.1:1", { kind: "health" });
      const settled = p.then((r) => r, (e) => e);
      await vi.advanceTimersByTimeAsync(2_600);
      const r = (await settled) as { ok: boolean; error: string; offline?: boolean };
      expect(r.ok).toBe(false);
      expect(r.offline).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a refused connection is offline with the calm message", async () => {
    vi.stubGlobal("fetch", (vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as FetchSig));
    try {
      const r = (await callEngine("http://127.0.0.1:1", { kind: "statsWeekly" })) as {
        ok: boolean; error: string; offline?: boolean;
      };
      expect(r.ok).toBe(false);
      expect(r.offline).toBe(true);
      expect(r.error).toBe("Quill engine is not running.");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a caller abort short-circuits with 'aborted'", async () => {
    vi.stubGlobal("fetch", hungFetch);
    try {
      const caller = new AbortController();
      const p = callEngine("http://127.0.0.1:1", { kind: "explain", body: {} as never }, caller.signal);
      const settled = p.then((r) => r, (e) => e);
      caller.abort();
      const r = (await settled) as { ok: boolean; error: string };
      expect(r.ok).toBe(false);
      expect(r.error).toBe("aborted");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("an HTTP error surfaces the engine's message and status", async () => {
    vi.stubGlobal("fetch", (vi.fn(async () => new Response(JSON.stringify({ error: "model busy" }), {
      status: 503,
    })) as unknown as FetchSig));
    try {
      const r = (await callEngine("http://127.0.0.1:1", { kind: "checkFast", body: { text: "hi" } as never })) as {
        ok: boolean; error: string; status?: number; offline?: boolean;
      };
      expect(r.ok).toBe(false);
      expect(r.status).toBe(503);
      expect(r.error).toBe("model busy");
      expect(r.offline).toBeFalsy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a healthy response round-trips as data", async () => {
    vi.stubGlobal("fetch", (vi.fn(async () => new Response(JSON.stringify({ ok: true, version: "0", rules: true, ai: true }), {
      status: 200,
    })) as unknown as FetchSig));
    try {
      const r = await callEngine("http://127.0.0.1:1", { kind: "health" });
      expect(r.ok && r.data.rules).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
