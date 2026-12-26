// Made-up model replies: how the engine copes with odd, slow or cut-off ones.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { analyzeWithAI, clearAiCache } from "../src/ai/analyzer.js";
import { streamChatCompletionFirstWins } from "../src/ai/client.js";
import { generateExplanation, streamReply, streamRewrite } from "../src/ai/generators.js";
import { MODELS_CONFIG } from "../src/config.js";

type Body = { model: string; max_tokens: number; messages: Array<{ content: string }> };
const PRIMARY = MODELS_CONFIG.fast.primary;
const originalUrl = MODELS_CONFIG.proxyBaseUrl;
let proxy: http.Server;
let requests: Body[];
let answer: (res: http.ServerResponse, body: Body) => void | Promise<void>;

const delta = (content: string, finish: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const say = (...parts: string[]) => (res: http.ServerResponse) =>
  void res.end(parts.map((p) => delta(p)).join("") + "data: [DONE]\n\n");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  proxy = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw) as Body;
    requests.push(body);
    await answer(res, body);
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("QUILL_PROXY_API_KEY", "test-fake-key");
  (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl =
    `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/v1`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = originalUrl;
  proxy.closeAllConnections();
  await new Promise((resolve) => proxy.close(resolve));
});

beforeEach(() => {
  requests = [];
  clearAiCache();
});

async function check(text: string, ...suggestions: Array<Record<string, unknown>>) {
  answer = say(JSON.stringify({ suggestions: suggestions.map((s) => ({ p: 0, message: "Fix.", category: "correctness", ...s })) }));
  return (await analyzeWithAI({ text, language: "en-US" })).suggestions;
}

async function rewrite(run: typeof streamRewrite, text = "Some draft text.") {
  let out = "";
  const result = await run({ text, mode: "improve", onDelta: (d) => (out += d) });
  return { out, ...result };
}

it("matches whole words, not letters inside a longer word", async () => {
  const text = "This information form is loose.";
  const found = await check(text, { original: "form", replacements: ["sheet"] });
  expect(found.map((s) => s.start)).toEqual([text.indexOf("form is")]);
  expect(await check("The dancers performed well.", { original: "form", replacements: ["shape"] })).toEqual([]);
});

it.each([
  ["Is this your building now?", "your", "you're building"],
  ["We went to the shop today.", "went", "We travelled"],
])("never offers a fix that would double a neighbouring word: %s", async (text, original, fix) => {
  expect(await check(text, { original, replacements: [fix] })).toEqual([]);
});

it("keeps whole suggestions when the time limit cuts a reply short, and asks again next time", async () => {
  const text = "She walk to teh shop every day.";
  answer = (res) => {
    res.write(delta('{"suggestions":[{"p":0,"original":"walk","replacements":["walks"],"category":"correctness","message":"Agree."},{"p":0,"orig'));
  };
  const first = await analyzeWithAI({ text, language: "en-US", totalTimeoutMs: 300 });
  expect(first.suggestions.map((s) => s.original)).toEqual(["walk"]);
  answer = say('{"suggestions":[]}');
  expect((await analyzeWithAI({ text, language: "en-US" })).model).toBe(PRIMARY);
});

it("does not show the model half a sentence of a long document", async () => {
  await check("The report was finished on time. ".repeat(600).trim());
  expect(requests[0].messages[1].content.length).toBeGreaterThan(13_000);
  expect(requests[0].messages[1].content).toMatch(/on time\.$/);
});

it("uses the fallback when the primary model answers with nothing", async () => {
  answer = (res, body) => (body.model === PRIMARY ? say() : say("From the fallback."))(res);
  expect(await rewrite(streamRewrite)).toMatchObject({ out: "From the fallback.", fellBack: true });
  let reply = "";
  await streamReply({ context: "Lunch?", intent: "yes", onDelta: (d) => (reply += d) });
  expect(reply).toBe("From the fallback.");
});

it("lets a rewrite that has started run past the first-word deadline", async () => {
  answer = async (res) => {
    for (const word of ["One ", "two ", "three ", "four."]) {
      res.write(delta(word));
      await sleep(120);
    }
    res.end("data: [DONE]\n\n");
  };
  let out = "";
  await streamChatCompletionFirstWins({ messages: [], ttftTimeoutMs: 250, onDelta: (d) => (out += d) });
  expect(out).toBe("One two three four.");
});

it("reports a rewrite that hit the length limit instead of passing it off as complete", async () => {
  answer = (res) => void res.end(delta("Only the first half", "length") + "data: [DONE]\n\n");
  await expect(rewrite(streamRewrite)).rejects.toThrow(/too long/);
});

it("allows longer output for longer input", async () => {
  answer = say("ok");
  await rewrite(streamRewrite, "A sentence of draft text. ".repeat(500));
  expect(requests.map((r) => r.max_tokens)).toContain(6500);
});

it("reads a last chunk that has no line break after it", async () => {
  answer = (res) => void res.end(delta("Almost ") + delta("done.").trimEnd());
  expect((await rewrite(streamRewrite)).out).toBe("Almost done.");
});

it("does not show an explanation that was cut off", async () => {
  answer = (res) => void res.end(delta("This is wrong because the", "length") + "data: [DONE]\n\n");
  const suggestion = { id: "a", start: 0, end: 3, original: "Teh", replacements: ["The"], category: "correctness" as const, title: "Spelling", message: "Typo.", explanation: "A slip.", source: "rules" as const };
  expect(await generateExplanation({ text: "Teh cat.", suggestion })).toBe("A slip.");
});

it.each(["best", "think"] as const)("moves a stalled %s rewrite to its fallback model", async (quality) => {
  const spec = MODELS_CONFIG[quality] as { primary: string; ttftTimeoutMs: number };
  const configured = spec.ttftTimeoutMs;
  spec.ttftTimeoutMs = 200;
  answer = (res, body) => (body.model === spec.primary ? res.flushHeaders() : say("Fallback.")(res));
  try {
    const run = streamRewrite({ text: "Draft.", mode: "improve", quality, onDelta: () => {} });
    await expect(Promise.race([run, sleep(2000)])).resolves.toMatchObject({ fellBack: true });
  } finally {
    spec.ttftTimeoutMs = configured;
  }
});
