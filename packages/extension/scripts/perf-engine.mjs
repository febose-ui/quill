// Measures the engine's latency per endpoint, as the extension calls it.
//   node scripts/perf-engine.mjs [engineUrl] [--runs N] [--json out.json]
// Defaults: http://127.0.0.1:8730, 5 runs per measurement (AI endpoints 3).
// Prints a Markdown table (median / p90 / min / max in ms).
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const base = (args.find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:8730").replace(/\/$/, "");
const RUNS = Number(flag("--runs", 5));
const AI_RUNS = Math.max(1, Math.min(RUNS, 3));
const jsonOut = flag("--json", null);

const SENT = [
  "I recieve teh weekly report every friday and it is very good for the team.",
  "In order to ship on time we needs to finalize the plan due to the fact that the launch date is close.",
  "Their going to review the draft tomorrow, and i think its basically ready.",
  "The new onboarding flow was designed by the team to reduce the number of steps that a user have to complete.",
  "We should of tested the sync engine more carefully before releasing it to alot of users.",
];
/** ~n words of realistic text with errors, unique per call so caches don't hide the work. */
function text(words, salt = "") {
  const out = [];
  let i = 0;
  while (out.join(" ").split(/\s+/).length < words) {
    out.push(SENT[i % SENT.length].replace("team", `team ${salt}${i}`));
    if (i % 4 === 3) out.push("\n\n");
    i++;
  }
  return out.join(" ").replace(/ \n\n /g, "\n\n");
}

const now = () => performance.now();
async function json(path, body) {
  const t0 = now();
  const r = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path} HTTP ${r.status}: ${JSON.stringify(data)}`);
  return { ms: now() - t0, data };
}
/** SSE: time to first delta and to done. */
async function sse(path, body) {
  const t0 = now();
  const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok || !r.body) throw new Error(`${path} HTTP ${r.status}`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "", first = null, chars = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf("\n\n")) >= 0) {
      const ev = buf.slice(0, k); buf = buf.slice(k + 2);
      const line = ev.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      const msg = JSON.parse(line.slice(5).trim());
      if (msg.error) throw new Error(`${path} stream error: ${msg.error}`);
      if (msg.delta) { if (first === null) first = now() - t0; chars += msg.delta.length; }
      if (msg.done) return { first, total: now() - t0, chars };
    }
  }
  return { first, total: now() - t0, chars };
}

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, median: q(0.5), p90: q(0.9), min: s[0], max: s[s.length - 1] };
};
const rows = [];
async function measure(name, runs, fn) {
  const xs = [];
  for (let i = 0; i < runs; i++) xs.push(await fn(i));
  const st = stats(xs);
  rows.push({ name, ...st });
  process.stderr.write(`${name}: median ${st.median.toFixed(0)} ms\n`);
}

const health = await json("/health");
process.stderr.write(`engine ${base}: ${JSON.stringify(health.data)}\n`);
const DICT = { language: "en-US", dictionary: [] };
const GOALS = { audience: "general", formality: "neutral", domain: "general", intent: "inform" };

await measure("GET /health", RUNS, async () => (await json("/health")).ms);
await measure("POST /check/fast, 100 words (new text)", RUNS, async (i) => (await json("/check/fast", { text: text(100, `a${i}x`), ...DICT })).ms);
await measure("POST /check/fast, 1,000 words (new text)", RUNS, async (i) => (await json("/check/fast", { text: text(1000, `b${i}x`), ...DICT })).ms);
const k1 = text(1000, "c");
await json("/check/fast", { text: k1, ...DICT });
await measure("POST /check/fast, 1,000 words, one word changed (typing)", RUNS, async (i) => (await json("/check/fast", { text: k1.replace("weekly", `weekly${i}`), ...DICT })).ms);
await measure("POST /check/fast, 1,000 words, unchanged (cache)", RUNS, async () => (await json("/check/fast", { text: k1, ...DICT })).ms);
await measure("POST /check (rules + AI), 100 words", AI_RUNS, async (i) => (await json("/check", { text: text(100, `d${i}x`), goals: GOALS, ...DICT })).ms);
await measure("POST /check (rules + AI), 1,000 words", AI_RUNS, async (i) => (await json("/check", { text: text(1000, `e${i}x`), goals: GOALS, ...DICT })).ms);
const sample = await json("/check/fast", { text: SENT[0], ...DICT });
const sug = sample.data.suggestions[0];
if (sug) await measure("POST /explain", AI_RUNS, async () => (await json("/explain", { text: SENT[0], suggestion: sug })).ms);
for (const quality of ["fast", "best", "think"]) {
  const firsts = [], totals = [];
  for (let i = 0; i < AI_RUNS; i++) {
    const r = await sse("/rewrite", { text: `${SENT[1]} (${i})`, mode: "improve", goals: GOALS, quality });
    firsts.push(r.first ?? r.total); totals.push(r.total);
  }
  rows.push({ name: `POST /rewrite improve, quality=${quality}: first token`, ...stats(firsts) });
  rows.push({ name: `POST /rewrite improve, quality=${quality}: complete`, ...stats(totals) });
  process.stderr.write(`/rewrite ${quality}: first ${stats(firsts).median.toFixed(0)} ms, total ${stats(totals).median.toFixed(0)} ms\n`);
}
{
  const firsts = [], totals = [];
  for (let i = 0; i < AI_RUNS; i++) {
    const r = await sse("/reply", { context: `Hi Sam, could you confirm the venue booking by Thursday? (${i})`, intent: "Say yes", goals: GOALS, quality: "fast" });
    firsts.push(r.first ?? r.total); totals.push(r.total);
  }
  rows.push({ name: "POST /reply, quality=fast: first token", ...stats(firsts) });
  rows.push({ name: "POST /reply, quality=fast: complete", ...stats(totals) });
}
await measure("GET /stats/weekly", RUNS, async () => (await json("/stats/weekly")).ms);

const f = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(1));
console.log("| Measurement | n | median | p90 | min | max |");
console.log("|---|---:|---:|---:|---:|---:|");
for (const r of rows) console.log(`| ${r.name} | ${r.n} | ${f(r.median)} | ${f(r.p90)} | ${f(r.min)} | ${f(r.max)} |`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ engine: base, health: health.data, at: new Date().toISOString(), rows }, null, 2));
