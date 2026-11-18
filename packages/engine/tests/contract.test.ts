import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MODELS_CONFIG } from "../src/config.js";
import { RulesChecker } from "../src/rules/languagetool.js";
import { QuillEngineServer } from "../src/server.js";
import { StatsStore } from "../src/stats/db.js";
import { suggestionId } from "../src/utils/hash.js";
import type {
  CheckFastResponse,
  CheckResponse,
  HealthResponse,
  RewriteMode,
  StatsWeeklyResponse,
} from "../src/types.js";
import { REWRITE_MODES } from "../src/types.js";

describe("Full HTTP Contract Tests (real LanguageTool + deterministic fake proxy)", () => {
  let rules: RulesChecker;
  let stats: StatsStore;
  let server: QuillEngineServer;
  let proxyServer: http.Server;
  let baseUrl = "";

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
          messages: Array<{ role: string; content: string }>;
        };
        const sys = body.messages[0]?.content ?? "";
        const usr = body.messages[1]?.content ?? "";

        let content = "Rewritten output.";
        if (sys.includes('"suggestions"') && sys.includes('"tone"')) {
          // Structured /check response
          const hasUtilize = usr.includes("utilize");
          content = JSON.stringify({
            suggestions: hasUtilize
              ? [
                  {
                    p: 0,
                    original: "utilize",
                    replacements: ["use"],
                    category: "clarity",
                    title: "Wordy verb",
                    message: "Use 'use' instead of 'utilize' for clarity.",
                    explanation: "Plain language keeps prose concise.",
                  },
                ]
              : [],
            tone: [{ label: "Informative", emoji: "📘", confidence: 0.88 }],
          });
        } else if (sys.includes("writing coach")) {
          content =
            "This replacement fixes the spelling error so the sentence reads naturally.";
        } else if (sys.includes("drafting a reply")) {
          content = "Sounds great, I will send the draft over shortly!";
        } else {
          content = "Polished and clear text.";
        }

        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream");
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
        );
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      proxyServer.listen(0, "127.0.0.1", () => resolve());
    });
    const proxyPort = (proxyServer.address() as AddressInfo).port;
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl =
      `http://127.0.0.1:${proxyPort}/v1`;
    process.env.QUILL_PROXY_API_KEY = "test-contract-key";

    rules = new RulesChecker({ ltPort: 18739 });
    await rules.start();
    stats = new StatsStore(":memory:");
    server = new QuillEngineServer({ rules, stats });
    const addr = await server.listen(0, "127.0.0.1");
    baseUrl = `http://${addr.host}:${addr.port}`;
  }, 35_000);

  afterAll(async () => {
    const t0 = Date.now();
    const step = (name: string) => console.log(`[contract teardown] ${name} +${Date.now() - t0}ms`);
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = origBaseUrl;
    if (origKey === undefined) {
      delete process.env.QUILL_PROXY_API_KEY;
    } else {
      process.env.QUILL_PROXY_API_KEY = origKey;
    }
    await server.close();
    step("engine server closed");
    await rules.stop();
    step("LanguageTool stopped");
    stats.close();
    // The fake proxy can keep pooled sockets open (the engine's outbound
    // keep-alives); force them after a short grace period so teardown is
    // bounded under a full parallel suite.
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => {
        try {
          (proxyServer as unknown as { closeAllConnections(): void }).closeAllConnections();
        } catch {
          /* not available */
        }
        resolve();
      }, 8_000);
      proxyServer.close(() => {
        clearTimeout(force);
        resolve();
      });
    });
    step("fake proxy closed");
  }, 35_000);

  it("allows chrome-extension://* CORS preflight and responses", async () => {
    const extOrigin = "chrome-extension://abcdefghijklmnop";
    const pre = await fetch(`${baseUrl}/health`, {
      method: "OPTIONS",
      headers: { Origin: extOrigin },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe(extOrigin);

    const res = await fetch(`${baseUrl}/health`, {
      headers: { Origin: extOrigin },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(extOrigin);
    const body = (await res.json()) as HealthResponse;
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe("string");
    expect(body.rules).toBe(true);
    expect(body.ai).toBe(true);
  });

  it("POST /check/fast returns exact UTF-16 offsets around emojis, stable IDs, and respects dictionary & en-GB", async () => {
    const text = "Hello 🚀👍🏽 world! Ths is a quillword test and I went too the store.";
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        language: "en-US",
        dictionary: ["quillword"],
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.length).toBeGreaterThanOrEqual(1);

    const originals = data.suggestions.map((s) => s.original);
    expect(originals).toContain("Ths");
    expect(originals).not.toContain("quillword");

    for (const s of data.suggestions) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
      expect(s.source).toBe("rules");
      expect(s.id).toBe(
        suggestionId(s.start, s.end, s.original, s.replacements[0]),
      );
      expect(["correctness", "clarity", "engagement", "delivery"]).toContain(
        s.category,
      );
    }

    // en-GB should accept "colour" while en-US flags it
    const gbRes = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "The colour of the sky is blue.",
        language: "en-GB",
      }),
    });
    const gbData = (await gbRes.json()) as CheckFastResponse;
    expect(gbData.suggestions.map((s) => s.original)).not.toContain("colour");

    const usRes = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "The colour of the sky is blue.",
        language: "en-US",
      }),
    });    const usData = (await usRes.json()) as CheckFastResponse;
    expect(usData.suggestions.map((s) => s.original)).toContain("colour");

    // Modern tech/workplace words should not produce spelling false positives
    const techRes = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "We reviewed carryover, oauth, mutex, and runbook updates during standup.",
        language: "en-US",
      }),
    });
    const techData = (await techRes.json()) as CheckFastResponse;
    expect(techData.suggestions).toHaveLength(0);
  });

  it("never corrects quoted material or reference-list entries (citation guard)", async () => {
    const text = [
      'She wrote "I definately wont forget this" in her diary.',
      "",
      "References",
      "Smith, J. (2020). Teh Case for Slower News. Example Press.",
      "",
      "After the list, checking resumes and teh goverment matters again.",
    ].join("\n");

    const res = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: "en-US" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    const originals = data.suggestions.map((s) => s.original).join("|").toLowerCase();

    // Quoted material and the reference entry stay untouched.
    expect(originals).not.toContain("definately");
    expect(originals).not.toContain("wont");
    expect(originals).not.toContain("teh case");
    // The diary sentence around the quote and the prose after the list are
    // still checked (the outside mistake is caught).
    expect(originals).toContain("goverment");
  });

  it("POST /check/fast handles 1,000-word document under 300ms on incremental / warm checks", async () => {
    const cleanPara =
      "Software teams often debate whether to build custom tooling or adopt existing platforms. Clear documentation helps new contributors understand architectural boundaries and avoid subtle bugs.";
    const paras = Array.from(
      { length: 40 },
      (_, i) => `Section ${i + 1}: ${cleanPara}`,
    );
    const doc1k = paras.join("\n\n");

    // Initial check populates paragraph cache
    await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: doc1k, language: "en-US" }),
    });

    // Incremental 1-paragraph edit on 1,000 words must be well under 300ms
    const edited = paras
      .map((p, i) => (i === 12 ? "This paragraph has a smple typo." : p))
      .join("\n\n");
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: edited, language: "en-US" }),
    });
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.some((s) => s.original === "smple")).toBe(true);
    expect(elapsed).toBeLessThan(300);
  });

  it("POST /check/fast prioritises the visible range and validates the optional hint", async () => {
    const filler =
      "The quarterly planning document is available for review in the shared workspace today.";
    const paras = Array.from(
      { length: 30 },
      (_, i) => `Paragraph ${i + 1}. ${filler}`,
    );
    // Brand-new text: nothing cached. The typo sits in paragraph 20, far from
    // the start, and inside the supplied visible range.
    paras[19] = "Paragraph 20. We noticed a smple typo in this visible paragraph.";
    const text = paras.join("\n\n");
    const rangeStart = text.indexOf("Paragraph 20.");
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        language: "en-US",
        visibleRange: { start: rangeStart, end: rangeStart + 120 },
      }),
    });
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.some((s) => s.original === "smple")).toBe(true);
    // Visible-first: the response does not wait for every distant paragraph.
    expect(elapsed).toBeLessThan(300);

    const bad = await fetch(`${baseUrl}/check/fast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello world.", visibleRange: { start: -2, end: 5 } }),
    });
    expect(bad.status).toBe(400);
  });

  it("POST /check/fast handles a brand-new 1,000-word document in under 300 ms", async () => {
    const times: number[] = [];
    for (let run = 0; run < 3; run++) {
      const para =
        `Run ${run}. Software teams often debate whether to build custom tooling or adopt existing platforms for their workflows and release pipelines. Clear documentation helps new contributors understand architectural boundaries, avoid subtle bugs, and ship reliable updates on schedule.`;
      const doc = Array.from({ length: 40 }, (_, i) => `Section ${run}-${i + 1}: ${para}`).join("\n\n");
      const t0 = performance.now();
      const res = await fetch(`${baseUrl}/check/fast`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: doc, language: "en-US" }),
      });
      const elapsed = performance.now() - t0;
      expect(res.status).toBe(200);
      times.push(elapsed);
    }
    times.sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(300);
  });

  it("learns from feedback: 'never show this again' removes a suggestion from later checks", async () => {
    const text = "The report has a smple typo and a teh mistake in it.";
    const check = async () => {
      const r = await fetch(`${baseUrl}/check/fast`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: "en-US" }),
      });
      return (await r.json()) as CheckFastResponse;
    };
    const before = await check();
    const target = before.suggestions.find((s) => s.original === "smple");
    expect(target).toBeDefined();

    const ev = await fetch(`${baseUrl}/stats/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "dismissed",
        category: target!.category,
        original: target!.original,
        title: target!.title,
        mute: true,
      }),
    });
    expect(ev.status).toBe(200);

    const after = await check();
    expect(after.suggestions.some((s) => s.original === "smple")).toBe(false);
    // Unrelated suggestions are untouched.
    expect(after.suggestions.some((s) => s.original === "teh")).toBe(true);
  });

  it("POST /check returns merged suggestions, score, tone, counts, and stats", async () => {
    const text = "We should utilize teh new API to ship faster.";
    const res = await fetch(`${baseUrl}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        language: "en-US",
        goals: {
          audience: "general",
          formality: "neutral",
          domain: "business",
          intent: "inform",
        },
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckResponse;
    expect(data.score).toBeGreaterThanOrEqual(0);
    expect(data.score).toBeLessThanOrEqual(100);
    expect(data.tone.length).toBeGreaterThanOrEqual(1);
    expect(data.tone[0].confidence).toBeGreaterThanOrEqual(0);
    expect(data.tone[0].confidence).toBeLessThanOrEqual(1);
    expect(data.stats.words).toBe(9);
    expect(data.stats.readingTimeSec).toBeGreaterThanOrEqual(1);
    expect(data.suggestions.map((s) => s.original)).toEqual(
      expect.arrayContaining(["utilize", "teh"]),
    );
    expect(data.counts.correctness + data.counts.clarity).toBeGreaterThanOrEqual(2);
  });

  it("POST /rewrite supports all 9 modes and SSE contract", async () => {
    for (const mode of REWRITE_MODES as readonly RewriteMode[]) {
      const res = await fetch(`${baseUrl}/rewrite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Please review this draft soon.",
          mode,
          ...(mode === "custom" ? { instruction: "Turn into haiku" } : {}),
        }),
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('data: {"delta":');
      expect(text).toContain('data: {"done":true}');
    }
  });

  it("POST /reply, POST /explain, POST /stats/event, GET /stats/weekly, and error responses follow contract", async () => {
    const replyRes = await fetch(`${baseUrl}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: "Hey, are we still on for 3pm?",
        intent: "Confirm 3pm works",
      }),
    });
    expect(replyRes.status).toBe(200);
    const replyRaw = await replyRes.text();
    expect(replyRaw).toContain('data: {"delta":');
    expect(replyRaw).toContain('data: {"done":true}');

    const explainRes = await fetch(`${baseUrl}/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Ths is broken.",
        suggestion: {
          id: "abc",
          start: 0,
          end: 3,
          original: "Ths",
          replacements: ["This"],
          category: "correctness",
          title: "Spelling",
          message: "Possible typo.",
          source: "rules",
        },
      }),
    });
    expect(explainRes.status).toBe(200);
    const explainBody = (await explainRes.json()) as {
      explanation: string;
      why?: string;
      example?: string;
    };
    expect(explainBody.explanation.length).toBeGreaterThan(5);
    // Additive optional explain fields (2026-11-18): one-line why + example.
    expect(explainBody.why).toBe("Possible typo.");
    expect(explainBody.example).toBe("Ths is broken. → This is broken.");

    const evRes = await fetch(`${baseUrl}/stats/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "accepted", category: "correctness" }),
    });
    expect(evRes.status).toBe(200);
    expect(await evRes.json()).toEqual({ ok: true });

    const weeklyRes = await fetch(`${baseUrl}/stats/weekly`);
    expect(weeklyRes.status).toBe(200);
    const weekly = (await weeklyRes.json()) as StatsWeeklyResponse;
    expect(weekly.accepted).toBeGreaterThanOrEqual(1);
    expect(weekly.byCategory.correctness).toBeGreaterThanOrEqual(1);
    expect(weekly.words).toBeGreaterThanOrEqual(9);
    expect(weekly.streakDays).toBeGreaterThanOrEqual(1);

    // 400 & 404 error contracts
    const badRes = await fetch(`${baseUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hi", mode: "bogus" }),
    });
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toHaveProperty("error");

    const notFound = await fetch(`${baseUrl}/nonexistent`);
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toHaveProperty("error");
  });
});
