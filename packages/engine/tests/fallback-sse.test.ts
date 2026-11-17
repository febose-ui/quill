import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearAiCache } from "../src/ai/analyzer.js";
import { MODELS_CONFIG } from "../src/config.js";
import type { RulesChecker } from "../src/rules/languagetool.js";
import { QuillEngineServer } from "../src/server.js";
import { StatsStore } from "../src/stats/db.js";
import type { Suggestion } from "../src/types.js";

type RecordedProxyReq = {
  model: string;
  stream: boolean;
  aborted: boolean;
};

describe("Fake proxy fallback, SSE streaming, cancel-on-disconnect, and AI offset validation", () => {
  let proxyServer: http.Server;
  let proxyPort = 0;
  let engineServer: QuillEngineServer;
  let engineUrl = "";
  let stats: StatsStore;

  let recordedRequests: RecordedProxyReq[] = [];
  let proxyBehavior: (
    model: string,
    body: { messages?: Array<{ role: string; content: string }> },
    req: http.IncomingMessage,
    res: http.ServerResponse,
    rec: RecordedProxyReq,
  ) => Promise<void> | void = async () => {};

  const origBaseUrl = MODELS_CONFIG.proxyBaseUrl;
  const origKey = process.env.QUILL_PROXY_API_KEY;

  beforeAll(async () => {
    proxyServer = http.createServer(async (req, res) => {
      if (req.method === "GET" && req.url === "/v1/models") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ data: [{ id: "claude-haiku-5-5" }] }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.from(c));
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          model: string;
          stream: boolean;
          messages?: Array<{ role: string; content: string }>;
        };
        const rec: RecordedProxyReq = {
          model: body.model,
          stream: Boolean(body.stream),
          aborted: false,
        };
        recordedRequests.push(rec);
        res.on("close", () => {
          if (!res.writableEnded) rec.aborted = true;
        });
        await proxyBehavior(body.model, body, req, res, rec);
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      proxyServer.listen(0, "127.0.0.1", () => resolve());
    });
    proxyPort = (proxyServer.address() as AddressInfo).port;
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl =
      `http://127.0.0.1:${proxyPort}/v1`;
    process.env.QUILL_PROXY_API_KEY = "test-fake-key";

    const fakeRules = {
      isHealthy: async () => true,
      check: async (params: { text: string }): Promise<Suggestion[]> => {
        const idx = params.text.indexOf("teh");
        if (idx === -1) return [];
        return [
          {
            id: "rule-teh-1",
            start: idx,
            end: idx + 3,
            original: "teh",
            replacements: ["the"],
            category: "correctness",
            title: "Spelling",
            message: "Possible typo found.",
            source: "rules",
          },
        ];
      },
    } as unknown as RulesChecker;

    stats = new StatsStore(":memory:");
    engineServer = new QuillEngineServer({ rules: fakeRules, stats });
    const addr = await engineServer.listen(0, "127.0.0.1");
    engineUrl = `http://${addr.host}:${addr.port}`;
  });

  afterAll(async () => {
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = origBaseUrl;
    if (origKey === undefined) {
      delete process.env.QUILL_PROXY_API_KEY;
    } else {
      process.env.QUILL_PROXY_API_KEY = origKey;
    }
    await engineServer.close();
    stats.close();
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  });

  beforeEach(() => {
    recordedRequests = [];
    clearAiCache();
  });

  function sendSseChunks(res: http.ServerResponse, deltas: string[]) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream");
    for (const d of deltas) {
      res.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: d } }] })}\n\n`,
      );
    }
    res.write("data: [DONE]\n\n");
    res.end();
  }

  async function readSseResponse(res: Response) {
    const raw = await res.text();
    const events: Array<{ delta?: string; done?: boolean; error?: string }> = [];
    for (const block of raw.split("\n\n")) {
      const trimmed = block.trim();
      if (!trimmed.startsWith("data:")) continue;
      events.push(JSON.parse(trimmed.slice(5).trim()));
    }
    return events;
  }

  it("falls back from claude-haiku-5-5 to gemini-3.5-flash-lite on HTTP 429", async () => {
    proxyBehavior = (model, _body, _req, res) => {
      if (model === "claude-haiku-5-5") {
        res.statusCode = 429;
        res.end(JSON.stringify({ error: "rate limited" }));
        return;
      }
      sendSseChunks(res, ["Concise ", "output."]);
    };

    const res = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "This is a verbose sentence that needs tightening.",
        mode: "shorten",
        quality: "fast",
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = await readSseResponse(res);
    expect(events).toEqual([
      { delta: "Concise " },
      { delta: "output." },
      { done: true },
    ]);
    expect(recordedRequests.map((r) => r.model)).toEqual([
      "claude-haiku-5-5",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("hands a slow /rewrite primary to the fast fallback within 1 s (streaming preview)", async () => {
    // Interactive rewrites must start writing quickly. The fast rewrite race
    // runs the existing fallback alongside the haiku primary and uses whichever
    // produces words first, so a stalled primary can't delay the preview
    // (unlike /check and /reply, which keep the 2 s fallback rule).
    proxyBehavior = async (model, _body, _req, res) => {
      if (model === "claude-haiku-5-5") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream");
        res.flushHeaders();
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 4000);
          res.on("close", () => { clearTimeout(timer); resolve(); });
        });
        return;
      }
      sendSseChunks(res, ["Fast ", "preview."]);
    };

    const t0 = Date.now();
    const res = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "This is a verbose sentence that needs tightening.",
        mode: "improve",
        quality: "fast",
      }),
    });
    const events = await readSseResponse(res);
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(1000);
    expect(events).toEqual([
      { delta: "Fast " },
      { delta: "preview." },
      { done: true },
    ]);
    expect(recordedRequests.map((r) => r.model)).toEqual([
      "claude-haiku-5-5",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("falls back from claude-haiku-5-5 to gemini-3.5-flash-lite after 2s with no first token", async () => {
    const origTtft = (MODELS_CONFIG.fast as { ttftTimeoutMs: number })
      .ttftTimeoutMs;
    // Keep real 2000ms behavior tested directly!
    expect(origTtft).toBe(2000);

    proxyBehavior = async (model, _body, _req, res) => {
      if (model === "claude-haiku-5-5") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream");
        res.flushHeaders();
        // Stall without sending any content token until aborted
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 4000);
          res.on("close", () => {
            clearTimeout(timer);
            resolve();
          });
        });
        if (!res.writableEnded) res.end();
        return;
      }
      sendSseChunks(res, ["Fast ", "fallback!"]);
    };

    const t0 = Date.now();
    const res = await fetch(`${engineUrl}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: "Can we ship tomorrow?",
        intent: "Say yes, by 2pm.",
        quality: "fast",
      }),
    });
    const events = await readSseResponse(res);
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeGreaterThanOrEqual(1900);
    expect(elapsed).toBeLessThan(3900);
    expect(events).toEqual([
      { delta: "Fast " },
      { delta: "fallback!" },
      { done: true },
    ]);
    expect(recordedRequests.map((r) => r.model)).toEqual([
      "claude-haiku-5-5",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("emits SSE error event when both primary and fallback fail", async () => {
    proxyBehavior = (_model, _body, _req, res) => {
      res.statusCode = 502;
      res.end("upstream down");
    };

    const res = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello world.", mode: "improve" }),
    });
    const events = await readSseResponse(res);
    expect(events).toHaveLength(1);
    expect(typeof events[0].error).toBe("string");
    expect(events[0].error?.length).toBeGreaterThan(0);
  });

  it("routes best to claude-opus-5-5 and think to gemini-4-hydrogen-xhigh", async () => {
    proxyBehavior = (model, _body, _req, res) => {
      sendSseChunks(res, [`ok:${model}`]);
    };

    const bestRes = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Draft text.",
        mode: "formal",
        quality: "best",
      }),
    });
    const bestEvents = await readSseResponse(bestRes);
    expect(bestEvents[0]).toEqual({ delta: "ok:claude-opus-5-5" });

    const thinkRes = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Draft text.",
        mode: "confident",
        quality: "think",
      }),
    });
    const thinkEvents = await readSseResponse(thinkRes);
    expect(thinkEvents[0]).toEqual({ delta: "ok:gemini-4-hydrogen-xhigh" });
  });

  it("cancels upstream proxy request when client disconnects mid-SSE stream", async () => {
    let upstreamClosed = false;
    proxyBehavior = async (_model, _body, _req, res) => {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/event-stream");
      res.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "First " } }] })}\n\n`,
      );
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5000);
        res.on("close", () => {
          upstreamClosed = true;
          clearTimeout(timer);
          resolve();
        });
      });
    };

    const ac = new AbortController();
    const res = await fetch(`${engineUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Long rewrite test.", mode: "expand" }),
      signal: ac.signal,
    });

    const reader = res.body!.getReader();
    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    ac.abort();

    await new Promise((r) => setTimeout(r, 150));
    expect(upstreamClosed).toBe(true);
  });

  it("validates AI offsets against UTF-16 text (with emojis), drops non-matching, and merges with rules", async () => {
    proxyBehavior = (_model, _body, _req, res) => {
      const jsonPayload = JSON.stringify({
        suggestions: [
          {
            // Hallucinated original that does not exist in text -> MUST be dropped
            p: 0,
            original: "nonexistent text",
            replacements: ["foo"],
            category: "clarity",
            title: "Bogus",
            message: "Should be dropped.",
          },
          {
            // Overlaps "teh" rule -> rules correctness should win dedupe
            p: 0,
            original: "teh",
            replacements: ["the"],
            category: "clarity",
            title: "Overlap",
            message: "Overlaps rule.",
          },
          {
            // Valid suggestion after multi-code-unit emojis
            p: 1,
            original: "really very quite good",
            replacements: ["excellent"],
            category: "engagement",
            title: "Weak modifier",
            message: "Use a stronger adjective.",
          },
        ],
        tone: [{ label: "Friendly", emoji: "😊", confidence: 0.91 }],
      });
      sendSseChunks(res, [jsonPayload]);
    };

    const text = "Hey 🚀👍🏽 teh launch is ready.\n\nThe demo was really very quite good today!";
    const res = await fetch(`${engineUrl}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: "en-US" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      suggestions: Suggestion[];
      score: number;
      tone: Array<{ label: string; emoji: string; confidence: number }>;
      counts: Record<string, number>;
      stats: { words: number; readingTimeSec: number; readability: number };
    };

    expect(data.suggestions).toHaveLength(2);
    for (const s of data.suggestions) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
    }
    expect(data.suggestions[0]).toMatchObject({
      original: "teh",
      category: "correctness",
      source: "rules",
    });
    expect(data.suggestions[1]).toMatchObject({
      original: "really very quite good",
      replacements: ["excellent"],
      category: "engagement",
      source: "ai",
    });
    expect(data.counts).toEqual({
      correctness: 1,
      clarity: 0,
      engagement: 1,
      delivery: 0,
    });
    expect(data.tone[0].label).toBe("Friendly");
    expect(data.stats.words).toBeGreaterThan(10);
  });
  it("keeps the check tone contract when the model leaves tone computation local", async () => {
    proxyBehavior = (_model, _body, _req, res) => {
      sendSseChunks(res, [JSON.stringify({ suggestions: [], tone: [] })]);
    };
    const res = await fetch(`${engineUrl}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Please review the updated draft." }),
    });
    const body = await res.json() as { tone: Array<{label: string; confidence: number}> };
    expect(res.status).toBe(200);
    expect(body.tone.length).toBeGreaterThan(0);
    expect(body.tone[0].label).toBe("Friendly");
    expect(body.tone[0].confidence).toBeGreaterThan(0);
  });

});
