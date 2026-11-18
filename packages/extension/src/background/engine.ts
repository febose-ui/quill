import type { EngineCall, EngineResult, StreamMessage, StreamStart } from "../shared/messages";
import { SseParser } from "../shared/sse";

const TIMEOUTS: Record<EngineCall["kind"], number> = {
  health: 2500,
  checkFast: 6000,
  check: 25000,
  explain: 25000,
  statsEvent: 5000,
  statsWeekly: 5000,
  originality: 60000,
  citation: 5000,
  aiScan: 45000,
};

function route(call: EngineCall): { method: "GET" | "POST"; path: string; body?: unknown } {
  switch (call.kind) {
    case "health": return { method: "GET", path: "/health" };
    case "checkFast": return { method: "POST", path: "/check/fast", body: call.body };
    case "check": return { method: "POST", path: "/check", body: call.body };
    case "explain": return { method: "POST", path: "/explain", body: call.body };
    case "statsEvent": return { method: "POST", path: "/stats/event", body: call.body };
    case "statsWeekly": return { method: "GET", path: "/stats/weekly" };
    case "originality": return { method: "POST", path: "/originality", body: call.body };
    case "citation": return { method: "POST", path: "/citation", body: call.body };
    case "aiScan": return { method: "POST", path: "/ai-scan", body: call.body };
  }
}

function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError; // fetch() rejects with TypeError when the connection fails
}

async function errorFromResponse(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: unknown };
    if (typeof j.error === "string") return j.error;
  } catch { /* not JSON */ }
  return `Engine returned HTTP ${res.status}`;
}

export async function callEngine<K extends EngineCall["kind"]>(
  baseUrl: string, call: EngineCall & { kind: K }, signal?: AbortSignal,
): Promise<EngineResult<K>> {
  const r = route(call);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), TIMEOUTS[call.kind]);
  signal?.addEventListener("abort", () => ctrl.abort(signal.reason), { once: true });
  try {
    const res = await fetch(baseUrl + r.path, {
      method: r.method,
      headers: r.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: r.body !== undefined ? JSON.stringify(r.body) : undefined,
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, status: res.status, error: await errorFromResponse(res) };
    const data = (await res.json()) as never;
    return { ok: true, data };
  } catch (e) {
    if (ctrl.signal.aborted && !signal?.aborted) {
      return { ok: false, error: "The engine took too long to answer.", offline: call.kind === "health" };
    }
    if (signal?.aborted) return { ok: false, error: "aborted" };
    if (isNetworkError(e)) return { ok: false, offline: true, error: "Quill engine is not running." };
    return { ok: false, error: String((e as Error)?.message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

/** Run /rewrite or /reply and forward every SSE event through `emit`. */
export async function streamEngine(
  baseUrl: string, start: StreamStart, emit: (m: StreamMessage) => void, signal: AbortSignal,
): Promise<void> {
  const path = start.kind === "rewrite" ? "/rewrite" : "/reply";
  let res: Response;
  try {
    res = await fetch(baseUrl + path, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(start.body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) return;
    emit({ type: "error", error: isNetworkError(e) ? "Quill engine is not running." : String(e), offline: isNetworkError(e) });
    return;
  }
  if (!res.ok || !res.body) {
    emit({ type: "error", error: await errorFromResponse(res) });
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  let finished = false;
  const handle = (evs: ReturnType<SseParser["push"]>) => {
    for (const ev of evs) {
      if (finished) return;
      if ("delta" in ev) emit({ type: "delta", delta: ev.delta });
      else if ("error" in ev) { finished = true; emit({ type: "error", error: ev.error }); }
      else { finished = true; emit({ type: "done" }); }
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      handle(parser.push(value));
      if (finished) { void reader.cancel(); return; }
    }
    handle(parser.end());
    if (!finished) emit({ type: "done" });
  } catch (e) {
    if (!signal.aborted) emit({ type: "error", error: "The stream was interrupted: " + String((e as Error)?.message ?? e) });
  }
}
