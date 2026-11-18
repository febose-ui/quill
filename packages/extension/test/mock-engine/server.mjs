#!/usr/bin/env node
// Mock Quill engine implementing docs/CONTRACT.md exactly (same paths, bodies,
// SSE framing, error shape, CORS). Used by unit/e2e tests and for manual runs:
//   node test/mock-engine/server.mjs --port 8730
// Test-only helpers live under /__mock/ and are not part of the contract.
import http from "node:http";
import { ruleSuggestions, fullCheck, rewrite, reply, explain, countWords } from "./rules.mjs";

const CATS = ["correctness", "clarity", "engagement", "delivery"];
const MODES = ["improve", "shorten", "expand", "formal", "casual", "confident", "friendly", "simplify", "custom"];
const QUALITIES = ["fast", "best", "think"];

export function createMockEngine(opts = {}) {
  const state = {
    checkDelayMs: opts.checkDelayMs ?? 250,
    fastDelayMs: opts.fastDelayMs ?? 0,
    streamDelayMs: opts.streamDelayMs ?? 12,
    ai: opts.ai ?? true,
    failNext: null, // { path, status, error }
    requests: [],
    stats: { events: [], words: 0 },
  };

  /** Mirrors the engine's deterministic buildExplainExtras for e2e flows. */
  function mockExplainExtras(text, sug) {
    const why = String(sug.message ?? "").trim();
    const first = Array.isArray(sug.replacements) ? sug.replacements[0] : undefined;
    const start = Number(sug.start), end = Number(sug.end);
    const offsetsOk = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start
      && end <= text.length && text.slice(start, end) === sug.original;
    if (!first || !offsetsOk) return why ? { why } : {};
    let sentStart = 0;
    for (let i = start - 1; i >= 0; i--) {
      const ch = text[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === "\n") { sentStart = i + 1; break; }
    }
    let sentEnd = text.length;
    for (let i = end; i < text.length; i++) {
      const ch = text[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === "\n") { sentEnd = i + 1; break; }
    }
    const before = text.slice(sentStart, sentEnd).trim();
    if (!before || before.length > 200) return { why };
    const prefix = text.slice(sentStart, start).replace(/^\s+/, "");
    const after = text.slice(end, sentEnd).replace(/\s+$/, "");
    let fixed = prefix + first + after;
    if (prefix && !/\s$/.test(first) && /^\S/.test(after)) fixed = prefix + first + " " + after;
    if (fixed === before) return { why };
    return { why, example: `${before} → ${fixed}` };
  }

  function cors(req, res) {
    const origin = req.headers.origin;
    // Contract: allow chrome-extension://*. Also allow local fixture origins for tests.
    if (origin && (origin.startsWith("chrome-extension://") || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type, accept");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };
  const bad = (res, msg, status = 400) => json(res, status, { error: msg });

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!raw) return {};
    return JSON.parse(raw);
  }

  async function sse(res, text, req) {
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", connection: "keep-alive" });
    let closed = false;
    req.on("close", () => { closed = true; });
    const pieces = text.match(/\s*\S+|\s+$/g) ?? [];
    for (const p of pieces) {
      if (closed) return;
      res.write(`data: ${JSON.stringify({ delta: p })}\n\n`);
      await new Promise((r) => setTimeout(r, state.streamDelayMs));
    }
    if (!closed) res.end(`data: ${JSON.stringify({ done: true })}\n\n`);
  }

  const validGoals = (g) => g === undefined || (g && typeof g === "object");

  const server = http.createServer(async (req, res) => {
    cors(req, res);
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    const url = new URL(req.url, "http://x");
    const path = url.pathname;
    let body = {};
    if (req.method === "POST") {
      try { body = await readBody(req); } catch { return bad(res, "Invalid JSON body"); }
    }
    if (!path.startsWith("/__mock")) state.requests.push({ method: req.method, path, body, at: Date.now() });
    if (state.failNext && state.failNext.path === path) {
      const f = state.failNext; state.failNext = null;
      return bad(res, f.error ?? "Mock failure", f.status ?? 500);
    }
    try {
      if (req.method === "GET" && path === "/health") return json(res, 200, { ok: true, version: "mock-1.0.0", rules: true, ai: state.ai });
      if (req.method === "POST" && path === "/check/fast") {
        if (typeof body.text !== "string") return bad(res, "`text` must be a string");
        if (state.fastDelayMs > 0) await new Promise((r) => setTimeout(r, state.fastDelayMs));
        return json(res, 200, { suggestions: ruleSuggestions(body.text, body) });
      }
      if (req.method === "POST" && path === "/check") {
        if (typeof body.text !== "string") return bad(res, "`text` must be a string");
        if (!validGoals(body.goals)) return bad(res, "`goals` must be an object");
        await new Promise((r) => setTimeout(r, state.checkDelayMs));
        const r = fullCheck(body.text, body);
        if (!state.ai) r.suggestions = r.suggestions.filter((s) => s.source === "rules");
        return json(res, 200, r);
      }
      if (req.method === "POST" && path === "/rewrite") {
        if (typeof body.text !== "string" || !body.text.trim()) return bad(res, "`text` must be a non-empty string");
        if (!MODES.includes(body.mode)) return bad(res, "Unknown `mode`");
        if (body.quality !== undefined && !QUALITIES.includes(body.quality)) return bad(res, "Unknown `quality`");
        if (body.text.includes("__mock_error__")) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`data: ${JSON.stringify({ delta: "Partial" })}\n\n`);
          return res.end(`data: ${JSON.stringify({ error: "Mock model failure" })}\n\n`);
        }
        return sse(res, rewrite(body.text, body.mode, body.instruction), req);
      }
      if (req.method === "POST" && path === "/reply") {
        if (typeof body.context !== "string" || typeof body.intent !== "string") return bad(res, "`context` and `intent` must be strings");
        if (body.quality !== undefined && !QUALITIES.includes(body.quality)) return bad(res, "Unknown `quality`");
        return sse(res, reply(body.context, body.intent), req);
      }
      if (req.method === "POST" && path === "/explain") {
        if (typeof body.text !== "string" || !body.suggestion) return bad(res, "`text` and `suggestion` are required");
        const sug = body.suggestion;
        const extras = mockExplainExtras(body.text, sug);
        return json(res, 200, {
          explanation: explain(body.text, sug),
          ...(extras.why ? { why: extras.why } : {}),
          ...(extras.example ? { example: extras.example } : {}),
        });
      }
      if (req.method === "POST" && path === "/stats/event") {
        if (!["accepted", "dismissed", "rewrite"].includes(body.type)) return bad(res, "Unknown event `type`");
        if (body.category !== undefined && !CATS.includes(body.category)) return bad(res, "Unknown `category`");
        state.stats.events.push({ type: body.type, category: body.category, at: Date.now() });
        return json(res, 200, { ok: true });
      }
      if (req.method === "GET" && path === "/stats/weekly") {
        const weekAgo = Date.now() - 7 * 864e5;
        const ev = state.stats.events.filter((e) => e.at >= weekAgo);
        const byCategory = { correctness: 0, clarity: 0, engagement: 0, delivery: 0 };
        for (const e of ev) if (e.type === "accepted" && e.category) byCategory[e.category]++;
        const checked = state.requests.filter((r) => r.path === "/check" && r.at >= weekAgo);
        const words = checked.reduce((a, r) => a + countWords(r.body.text ?? ""), 0);
        const days = new Set(state.requests.filter((r) => r.at >= weekAgo).map((r) => new Date(r.at).toDateString()));
        return json(res, 200, { words, accepted: ev.filter((e) => e.type === "accepted").length, byCategory, streakDays: days.size });
      }
      // ---- test helpers (not part of the contract) ----
      if (path === "/__mock/requests") return json(res, 200, state.requests);
      if (path === "/__mock/reset" && req.method === "POST") { state.requests = []; state.stats.events = []; state.failNext = null; Object.assign(state, body.config ?? {}); return json(res, 200, { ok: true }); }
      if (path === "/__mock/config" && req.method === "POST") { Object.assign(state, body); return json(res, 200, { ok: true }); }
      return bad(res, `No route for ${req.method} ${path}`, 404);
    } catch (e) {
      return bad(res, String(e?.message ?? e), 500);
    }
  });

  return {
    server,
    state,
    listen(port = 8730, host = "127.0.0.1") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    close() { return new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }); },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf("--port");
  const port = i > -1 ? Number(process.argv[i + 1]) : Number(process.env.PORT ?? 8730);
  const eng = createMockEngine();
  eng.listen(port).then((p) => console.log(`[mock-engine] listening on http://127.0.0.1:${p}`));
}
