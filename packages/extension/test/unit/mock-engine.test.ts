// @vitest-environment node
// Contract conformance of the mock engine against docs/CONTRACT.md: every endpoint,
// response shapes, SSE framing, error shape and CORS (incl. the preflight Chrome
// sends from chrome-extension:// origins). Real HTTP over a random port.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMockEngine } from "../mock-engine/server.mjs";
import { hashId, rewrite, reply } from "../mock-engine/rules.mjs";
import { SseParser } from "../../src/shared/sse";
import { CATEGORIES, REWRITE_MODES, type Suggestion } from "../../src/shared/contract";

const eng = createMockEngine({ checkDelayMs: 0, streamDelayMs: 0 });
let base = "";
const ORIGIN = "chrome-extension://abc";

beforeAll(async () => { base = `http://127.0.0.1:${await eng.listen(0)}`; });
afterAll(() => eng.close());
beforeEach(() => {
  Object.assign(eng.state, { checkDelayMs: 0, streamDelayMs: 0, ai: true, failNext: null, requests: [] });
  eng.state.stats.events = [];
  eng.state.originality = { docs: [], nextId: 1 };
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const get = (path: string) => fetch(base + path, { headers: { origin: ORIGIN } });

function expectSuggestion(s: Suggestion, text: string) {
  expect(Object.keys(s).sort()).toEqual(expect.arrayContaining(["category", "end", "id", "message", "original", "replacements", "source", "start", "title"]));
  expect(typeof s.id).toBe("string");
  expect(Number.isInteger(s.start) && Number.isInteger(s.end) && s.start <= s.end).toBe(true);
  expect(text.slice(s.start, s.end)).toBe(s.original);
  expect(Array.isArray(s.replacements) && s.replacements.every((r) => typeof r === "string")).toBe(true);
  expect(CATEGORIES).toContain(s.category);
  expect(["rules", "ai"]).toContain(s.source);
  expect(s.title.length).toBeGreaterThan(0);
  expect(s.message.length).toBeGreaterThan(0);
  if (s.explanation !== undefined) expect(typeof s.explanation).toBe("string");
  // Contract: id = stable hash of start+end+original+first replacement.
  expect(s.id).toBe(hashId(s.start, s.end, s.original, s.replacements[0]));
}

async function readSse(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
  const raw = await res.text();
  const p = new SseParser();
  return { raw, events: [...p.push(raw), ...p.end()] };
}

describe("GET /health", () => {
  it("returns { ok, version, rules, ai }", async () => {
    const r = await get("/health");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^application\/json/);
    const j = await r.json();
    expect(j).toEqual({ ok: true, version: expect.any(String), rules: true, ai: true });
    eng.state.ai = false;
    expect((await (await get("/health")).json()).ai).toBe(false);
  });
});

describe("POST /check/fast", () => {
  const text = "Teh team will recieve alot of email. i think it is very good.  Done";
  it("returns rules-only suggestions in contract shape with UTF-16 offsets", async () => {
    const j = await (await post("/check/fast", { text, language: "en-US" })).json();
    expect(Object.keys(j)).toEqual(["suggestions"]);
    expect(j.suggestions.length).toBeGreaterThan(4);
    for (const s of j.suggestions) { expectSuggestion(s, text); expect(s.source).toBe("rules"); }
    const originals = j.suggestions.map((s: Suggestion) => s.original);
    expect(originals).toEqual(expect.arrayContaining(["Teh", "recieve", "alot", "i", "very good", "  "]));
  });
  it("offsets count emoji as two code units", async () => {
    const t = "😀😀 teh";
    const j = await (await post("/check/fast", { text: t })).json();
    const s = j.suggestions.find((x: Suggestion) => x.original === "teh");
    expect(s.start).toBe(t.indexOf("teh"));
    expect(s.start).toBe(5);
  });
  it("respects the dictionary (case-insensitive) and en-GB", async () => {
    const j = await (await post("/check/fast", { text: "Teh color", dictionary: ["TEH"], language: "en-GB" })).json();
    expect(j.suggestions.map((s: Suggestion) => [s.original, s.replacements[0]])).toEqual([["color", "colour"]]);
  });
  it("is stable: same text, same ids", async () => {
    const a = await (await post("/check/fast", { text })).json();
    const b = await (await post("/check/fast", { text })).json();
    expect(a.suggestions.map((s: Suggestion) => s.id)).toEqual(b.suggestions.map((s: Suggestion) => s.id));
  });
  it("rejects a missing text with 400 { error }", async () => {
    const r = await post("/check/fast", { nope: 1 });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: expect.any(String) });
  });
});

describe("POST /check", () => {
  const long = "This sentence " + "keeps going and going ".repeat(9) + "until it is far too long to read.";
  const text = `Teh plan is nice. ${long} We should ship it.`;
  it("returns suggestions, score, tone, counts, stats, aiWriting and categoryScores", async () => {
    const j = await (await post("/check", { text, goals: { audience: "general", formality: "neutral", domain: "general", intent: "inform" } })).json();
    expect(Object.keys(j).sort()).toEqual(["aiWriting", "categoryScores", "counts", "score", "stats", "suggestions", "tone"]);
    for (const s of j.suggestions) expectSuggestion(s, text);
    expect(j.suggestions.some((s: Suggestion) => s.source === "ai" && s.category === "clarity")).toBe(true);
    expect(Number.isInteger(j.score) && j.score >= 0 && j.score <= 100).toBe(true);
    // Additive (2026-11-18): per-category dials mirror the engine's contract.
    expect(Object.keys(j.categoryScores).sort()).toEqual([...CATEGORIES].sort());
    for (const c of CATEGORIES) {
      expect(Number.isInteger(j.categoryScores[c])).toBe(true);
      expect(j.categoryScores[c]).toBeGreaterThanOrEqual(30);
      expect(j.categoryScores[c]).toBeLessThanOrEqual(100);
      if (j.counts[c] === 0) expect(j.categoryScores[c]).toBe(99);
    }
    // Additive (2026-11-18): local AI-writing heuristic signal.
    expect(["low", "medium", "high"]).toContain(j.aiWriting.label);
    expect(j.aiWriting.likelihood).toBeGreaterThanOrEqual(0);
    expect(j.aiWriting.likelihood).toBeLessThanOrEqual(1);
    expect(Array.isArray(j.aiWriting.evidence)).toBe(true);
    expect(typeof j.aiWriting.disclaimer).toBe("string");
    for (const t of j.tone) {
      expect(Object.keys(t).sort()).toEqual(["confidence", "emoji", "label"]);
      expect(t.confidence >= 0 && t.confidence <= 1).toBe(true);
    }
    expect(Object.keys(j.counts).sort()).toEqual([...CATEGORIES].sort());
    for (const c of CATEGORIES) expect(j.counts[c]).toBe(j.suggestions.filter((s: Suggestion) => s.category === c).length);
    expect(Object.keys(j.stats).sort()).toEqual(["avgSentenceWords", "gradeBand", "readability", "readingTimeSec", "words"]);
    expect(j.stats.words).toBeGreaterThan(40);
    expect(j.stats.avgSentenceWords).toBeGreaterThan(0);
    expect(["Grade 5", "Grade 6", "Grade 7", "Grades 8-9", "Grades 10-12", "College", "College graduate"]).toContain(j.stats.gradeBand);
  });
  it("drops AI suggestions when AI is off", async () => {
    eng.state.ai = false;
    const j = await (await post("/check", { text })).json();
    expect(j.suggestions.every((s: Suggestion) => s.source === "rules")).toBe(true);
  });
  it("an empty text scores 100 with zero counts", async () => {
    const j = await (await post("/check", { text: "" })).json();
    expect(j.score).toBe(100);
    expect(j.suggestions).toEqual([]);
    expect(j.stats.words).toBe(0);
  });
  it("rejects bad input with 400 { error }", async () => {
    for (const body of [{ text: 5 }, { text: "x", goals: "formal" }]) {
      const r = await post("/check", body);
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: expect.any(String) });
    }
  });
});

describe("POST /ai-scan", () => {
  const monarch =
    "In today's world, it is important to note that furthermore the migration of monarch butterflies spans thousands of miles across North America every single year without fail, and moreover this journey remains remarkable for scientists and observers alike who track it annually.";

  it("fuses a model judge with the local heuristic for long enough text", async () => {
    const r = await post("/ai-scan", { text: monarch });
    expect(r.status).toBe(200);
    const j = (await r.json()) as {
      verdict: { label: string; likelihood: number; disclaimer: string; evidence: unknown[]; summary: string };
      local: { likelihood: number };
      model?: { likelihood: number; reasons: string[]; model: string };
      offline?: boolean;
    };
    expect(Object.keys(j).sort()).toEqual(["local", "model", "verdict"]);
    expect(j.model).toBeDefined();
    expect(j.verdict.likelihood).toBeGreaterThanOrEqual(0.01);
    expect(j.verdict.likelihood).toBeLessThanOrEqual(0.97);
    // The verdict is a weighted fusion, not an amplifier: with a high local
    // reading the judge's mid-range nudge pulls it toward the model.
    expect(j.model!.likelihood).toBeLessThan(j.local.likelihood);
    expect(j.verdict.likelihood).toBeGreaterThan(j.model!.likelihood);
    expect(j.verdict.likelihood).toBeLessThan(j.local.likelihood);
    expect(j.verdict.label).toBe("high");
    expect(j.verdict.summary).toContain("Deep scan says");
    expect(j.verdict.disclaimer).toContain("not proof of AI authorship");
    expect(Array.isArray(j.verdict.evidence)).toBe(true);
    expect(j.offline).toBeUndefined();
  });

  it("returns only the local verdict for short text and 400 for empty", async () => {
    const short = await post("/ai-scan", { text: "Too short to judge at all here." });
    expect(short.status).toBe(200);
    const j = (await short.json()) as { verdict: { likelihood: number }; local: { likelihood: number }; model?: unknown };
    expect(j.verdict.likelihood).toBe(j.local.likelihood);
    expect(j.model).toBeUndefined();
    expect((await post("/ai-scan", { text: "  " })).status).toBe(400);
  });
});

describe("POST /rewrite (SSE)", () => {
  it("streams `data: {\"delta\"}` frames then `data: {\"done\":true}` for every mode", async () => {
    for (const mode of REWRITE_MODES) {
      const text = "i think teh plan is very good";
      const { raw, events } = await readSse(await post("/rewrite", { text, mode, instruction: "make it pop", quality: "fast" }));
      // Exact framing: every frame is one `data: <json>` line followed by a blank line.
      expect(raw).toMatch(/^(data: \{[^\n]*\}\n\n)+$/);
      expect(events.at(-1)).toEqual({ done: true });
      const deltas = events.slice(0, -1);
      expect(deltas.length).toBeGreaterThan(1);
      expect(deltas.every((e) => "delta" in e)).toBe(true);
      expect(deltas.map((e) => (e as { delta: string }).delta).join("")).toBe(rewrite(text, mode, "make it pop"));
    }
  });
  it("streams an error event after partial output for __mock_error__", async () => {
    const { events } = await readSse(await post("/rewrite", { text: "x __mock_error__", mode: "improve" }));
    expect(events).toEqual([{ delta: "Partial" }, { error: expect.any(String) }]);
  });
  it("rejects bad requests with 400 { error } (not a stream)", async () => {
    for (const body of [{ text: "", mode: "improve" }, { text: "x", mode: "poem" }, { text: "x", mode: "improve", quality: "turbo" }]) {
      const r = await post("/rewrite", body);
      expect(r.status).toBe(400);
      expect(r.headers.get("content-type")).toMatch(/^application\/json/);
      expect(await r.json()).toEqual({ error: expect.any(String) });
    }
  });
});

describe("POST /reply (SSE)", () => {
  it("streams the reply and ends with done", async () => {
    const { events } = await readSse(await post("/reply", { context: "Can we meet Friday?", intent: "say yes", quality: "best" }));
    expect(events.at(-1)).toEqual({ done: true });
    expect(events.slice(0, -1).map((e) => (e as { delta: string }).delta).join("")).toBe(reply("Can we meet Friday?", "say yes"));
  });
  it("rejects missing fields and bad quality with 400", async () => {
    expect((await post("/reply", { context: "x" })).status).toBe(400);
    expect((await post("/reply", { context: "x", intent: "y", quality: "max" })).status).toBe(400);
  });
});

describe("POST /explain", () => {
  it("returns { explanation } plus the additive why and example fields", async () => {
    const text = "teh";
    const [s] = (await (await post("/check/fast", { text })).json()).suggestions;
    const j = await (await post("/explain", { text, suggestion: s })).json();
    expect(j.explanation).toEqual(expect.stringContaining("the"));
    expect(j.why).toBe(s.message);
    // "teh" is the whole sentence, so the before/after example is trivial but present.
    expect(j.example).toBe("teh → the");
  });
  it("rejects a missing suggestion with 400", async () => {
    expect((await post("/explain", { text: "x" })).status).toBe(400);
  });
});

describe("stats", () => {
  it("POST /stats/event records events and GET /stats/weekly aggregates them", async () => {
    for (const ev of [{ type: "accepted", category: "correctness" }, { type: "accepted", category: "clarity" }, { type: "dismissed", category: "clarity" }, { type: "rewrite" }]) {
      const r = await post("/stats/event", ev);
      expect(await r.json()).toEqual({ ok: true });
    }
    await post("/check", { text: "one two three" });
    const w = await (await get("/stats/weekly")).json();
    expect(Object.keys(w).sort()).toEqual(["accepted", "byCategory", "streakDays", "words"]);
    expect(w.accepted).toBe(2);
    expect(w.byCategory).toEqual({ correctness: 1, clarity: 1, engagement: 0, delivery: 0 });
    expect(w.words).toBe(3);
    expect(w.streakDays).toBeGreaterThanOrEqual(1);
  });
  it("rejects unknown types and categories with 400", async () => {
    expect((await post("/stats/event", { type: "liked" })).status).toBe(400);
    expect((await post("/stats/event", { type: "accepted", category: "style" })).status).toBe(400);
  });
});

describe("POST /originality", () => {
  const monarch = "The migration of monarch butterflies spans thousands of miles across North America every single year without fail.";

  it("indexes a scan and returns no matches the first time", async () => {
    const r = await post("/originality", { title: "Essay A", text: monarch });
    expect(r.status).toBe(200);
    const j = (await r.json()) as Record<string, unknown>;
    expect(Object.keys(j).sort()).toEqual(["documentId", "matches", "summary", "title", "words"]);
    expect(j.title).toBe("Essay A");
    expect(j.matches).toEqual([]);
    expect(String(j.summary)).toContain("No shared passages");
  });

  it("reports a shared passage with an earlier scan", async () => {
    await post("/originality", { title: "Essay A", text: monarch });
    const r = await post("/originality", {
      title: "Essay B",
      text: `My cousin wrote that ${monarch} Which amazed me.`,
    });
    const j = (await r.json()) as { matches: Array<{ title: string; overlap: number; passages: Array<{ text: string; words: number }> }> };
    expect(j.matches).toHaveLength(1);
    expect(j.matches[0].title).toBe("Essay A");
    expect(j.matches[0].overlap).toBeGreaterThan(0);
    expect(j.matches[0].overlap).toBeLessThanOrEqual(1);
    expect(j.matches[0].passages[0].words).toBeGreaterThanOrEqual(8);
    expect(j.matches[0].passages[0].text).toContain("migration of monarch butterflies");
  });

  it("never matches a document against the row it just created", async () => {
    const r = await post("/originality", { title: "Only", text: monarch });
    const j = (await r.json()) as { matches: unknown[] };
    expect(j.matches).toEqual([]);
  });

  it("rejects empty text with 400", async () => {
    expect((await post("/originality", { text: "   " })).status).toBe(400);
  });
});

describe("POST /citation", () => {
  it("formats all three styles by default", async () => {
    const r = await post("/citation", {
      source: "web",
      fields: { authors: "Jane Doe", title: "How Bees Navigate", container: "Nature Notes", year: "2026", url: "https://x.example/bees" },
    });
    expect(r.status).toBe(200);
    const j = (await r.json()) as { citations: Array<{ style: string; bibliography: string; inText: string }>; notes: string[] };
    expect(j.citations.map((c) => c.style)).toEqual(["apa", "mla", "chicago", "harvard"]);
    for (const c of j.citations) {
      expect(c.bibliography).toContain("How Bees Navigate");
      expect(c.inText).toBe("(Jane Doe, 2026)");
    }
    expect(j.notes).toEqual([]);
  });

  it("notes when no authors are given", async () => {
    const r = await post("/citation", { source: "book", fields: { title: "Silent Spring", container: "Houghton Mifflin", year: "1962" } });
    const j = (await r.json()) as { citations: Array<{ inText: string }>; notes: string[] };
    expect(j.notes.join(" ")).toContain("No authors given");
    expect(j.citations[0].inText).toContain("Silent Spring");
  });

  it("honours a styles subset and rejects bad input", async () => {
    const ok = await post("/citation", { source: "journal", styles: ["apa"], fields: { title: "Sleep and Memory", container: "J. Neurosci", year: "2025", volume: "45", pages: "120-135" } });
    const j = (await ok.json()) as { citations: Array<{ style: string; bibliography: string }> };
    expect(j.citations).toHaveLength(1);
    expect(j.citations[0].style).toBe("apa");
    expect(j.citations[0].bibliography).toContain("journal");
    expect((await post("/citation", { source: "podcast", fields: {} })).status).toBe(400);
    expect((await post("/citation", { source: "web", fields: {}, styles: ["turabian"] })).status).toBe(400);
    expect((await post("/citation", { source: "web", fields: {}, styles: ["harvard"] })).status).toBe(200);
  });
});

describe("errors", () => {
  it("unknown routes are 404 { error }", async () => {
    const r = await get("/nope");
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: expect.any(String) });
  });
  it("invalid JSON is 400 { error }", async () => {
    const r = await post("/check", "{not json");
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: expect.any(String) });
  });
  it("failNext makes the next call to a path fail once with the given status", async () => {
    eng.state.failNext = { path: "/check/fast", status: 503, error: "busy" };
    const r = await post("/check/fast", { text: "x" });
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "busy" });
    expect((await post("/check/fast", { text: "x" })).status).toBe(200);
  });
});

describe("CORS", () => {
  it("answers the chrome-extension:// preflight for JSON POSTs", async () => {
    const r = await fetch(base + "/check", {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type", "access-control-request-private-network": "true" },
    });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(r.headers.get("access-control-allow-methods")).toMatch(/POST/);
    expect(r.headers.get("access-control-allow-headers")?.toLowerCase()).toMatch(/content-type/);
    expect(r.headers.get("access-control-allow-private-network")).toBe("true");
    expect(r.headers.get("vary")).toMatch(/Origin/);
  });
  it("sets Access-Control-Allow-Origin on JSON and SSE responses for extension origins", async () => {
    expect((await get("/health")).headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const r = await post("/rewrite", { text: "x", mode: "improve" });
    expect(r.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    await r.text();
    const e = await post("/check", { text: 1 });
    expect(e.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });
  it("does not allow arbitrary web origins", async () => {
    const r = await fetch(base + "/health", { headers: { origin: "https://evil.example" } });
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});
