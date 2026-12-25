// Side panel component + connection tests (happy-dom, mocked chrome Port and engine).
import { vi } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";
import type { Category, Suggestion } from "../../src/shared/contract";
import type { BackgroundToPanel, DocState, EngineCall } from "../../src/shared/messages";
import { emptyCounts } from "../../src/shared/messages";

type Fn = (...a: any[]) => void;
function event() {
  const ls = new Set<Fn>();
  return {
    addListener: (l: Fn) => ls.add(l),
    removeListener: (l: Fn) => ls.delete(l),
    hasListeners: () => ls.size > 0,
    emit: (...a: unknown[]) => ls.forEach((l) => l(...a)),
  };
}

export type FakePort = ReturnType<typeof makePort>;
export function makePort(name: string) {
  const onMessage = event();
  const onDisconnect = event();
  const posted: any[] = [];
  return {
    name, posted, onMessage, onDisconnect,
    postMessage: vi.fn((m: unknown) => { posted.push(m); }),
    disconnect: vi.fn(),
    /** Service worker -> panel. */
    emit(m: BackgroundToPanel) { onMessage.emit(m); },
    /** Simulate the worker going away. */
    drop() { onDisconnect.emit(); },
  };
}

export type EngineHandler = (call: EngineCall) => unknown;

export function installChrome(opts: { activeTab?: { id: number; windowId: number; url: string }; tabUrls?: Record<number, string>; engine?: EngineHandler } = {}) {
  const c = (globalThis as any).chrome;
  const ports: FakePort[] = [];
  const tabUrls: Record<number, string> = { ...(opts.tabUrls ?? {}) };
  if (opts.activeTab) tabUrls[opts.activeTab.id] = opts.activeTab.url;
  const onActivated = event();
  const onUpdated = event();
  const onFocusChanged = event();
  const engineCalls: EngineCall[] = [];
  const handler: EngineHandler = opts.engine ?? defaultEngine;
  c.runtime.connect = vi.fn(({ name }: { name: string }) => { const p = makePort(name); ports.push(p); return p; });
  c.runtime.sendMessage = vi.fn(async (msg: { type: string; call: EngineCall }) => {
    if (msg.type !== "engine") return undefined;
    engineCalls.push(msg.call);
    return handler(msg.call);
  });
  c.tabs = {
    query: vi.fn(async () => (opts.activeTab ? [{ ...opts.activeTab, active: true }] : [])),
    get: vi.fn(async (id: number) => ({ id, url: tabUrls[id] ?? "" })),
    sendMessage: vi.fn(async () => undefined),
    onActivated, onUpdated,
  };
  c.windows = { getCurrent: vi.fn(async () => ({ id: opts.activeTab?.windowId ?? 1 })), onFocusChanged };
  return { ports, engineCalls, tabUrls, onActivated, onUpdated, onFocusChanged, lastPort: () => ports[ports.length - 1] };
}

export const WEEKLY = { words: 1234, accepted: 17, byCategory: { correctness: 9, clarity: 4, engagement: 3, delivery: 1 }, streakDays: 4 };

export function defaultEngine(call: EngineCall): unknown {
  switch (call.kind) {
    case "health": return { ok: true, data: { ok: true, version: "t", rules: true, ai: true } };
    case "statsWeekly": return { ok: true, data: WEEKLY };
    case "explain": {
      const s = call.body.suggestion;
      const first = s.replacements[0];
      const start = Number(s.start), end = Number(s.end);
      const offsetsOk = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start
        && end <= call.body.text.length && call.body.text.slice(start, end) === s.original;
      const why = String(s.message ?? "").trim();
      if (!first || !offsetsOk) return { ok: true, data: { explanation: `Because “${s.original}” is misspelled.`, ...(why ? { why } : {}) } };
      const text = call.body.text as string;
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
      const prefix = text.slice(sentStart, start).replace(/^\s+/, "");
      const after = text.slice(end, sentEnd).replace(/\s+$/, "");
      let fixed = prefix + first + after;
      if (prefix && !/\s$/.test(first) && /^\S/.test(after)) fixed = prefix + first + " " + after;
      return {
        ok: true,
        data: {
          explanation: `Because “${s.original}” is misspelled.`,
          why,
          ...(fixed !== before ? { example: `${before} → ${fixed}` } : {}),
        },
      };
    }
    default: return { ok: false, error: "unexpected" };
  }
}

let n = 0;
export function sug(category: Category, original: string, replacements: string[], start: number, extra: Partial<Suggestion> = {}): Suggestion {
  return {
    id: extra.id ?? `s${++n}`, start, end: start + original.length, original, replacements, category,
    title: extra.title ?? (category === "correctness" ? "Spelling" : category === "clarity" ? "Wordy phrase" : category === "engagement" ? "Bland word" : "Hedging"),
    message: extra.message ?? `Message for ${original}.`, source: "rules", ...extra,
  };
}

export const TEXT = "I recieve teh letter in order to read it. It was very good. I think it is fine.";
export function sampleSuggestions(): Suggestion[] {
  return [
    sug("clarity", "in order to", ["to"], 21, { id: "c1" }),
    sug("correctness", "teh", ["the"], 10, { id: "k2" }),
    sug("correctness", "recieve", ["receive"], 2, { id: "k1" }),
    sug("engagement", "very good", ["excellent", "great"], 49, { id: "e1" }),
    sug("delivery", "I think", [""], 60, { id: "d1", title: "Hedging" }),
  ];
}

export function docState(patch: Partial<DocState> = {}): DocState {
  const suggestions = patch.suggestions ?? sampleSuggestions();
  const counts = emptyCounts();
  for (const s of suggestions) counts[s.category]++;
  return {
    fieldId: "f1", mode: "field", url: "https://example.com/compose", host: "example.com", title: "Compose",
    text: TEXT, suggestions, score: 72, tone: [{ label: "Confident", emoji: "💪", confidence: 0.8 }, { label: "Friendly", emoji: "🙂", confidence: 0.35 }],
    counts, stats: { words: 17, readingTimeSec: 5, readability: 74 }, status: "ok", updatedAt: Date.now(), ...patch,
  };
}

export async function flush(ms = 0) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}

export async function mount(node: preact.ComponentChild) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  await act(async () => { render(node, root); });
  await flush();
  return {
    root,
    $: <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel as any),
    $$: <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel as any)],
    async unmount() { await act(async () => { render(null, root); }); root.remove(); },
  };
}

export async function click(el: Element | null | undefined) {
  if (!el) throw new Error("click: element not found");
  await act(async () => { (el as HTMLElement).click(); });
  await flush();
}

export async function key(el: Element | null | undefined, k: string) {
  if (!el) throw new Error("key: element not found");
  await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
  await flush(20);
}

export function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

// ============================================================================ tests
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../src/sidepanel/App";
import { createPanelConnection, type PanelConnection } from "../../src/sidepanel/connection";
import { CLEAN_TEXT, NO_FIELD_TEXT } from "../../src/sidepanel/components/States";
import { LEAVE_MS, UNDO_HINT } from "../../src/sidepanel/components/Suggestions";
import { ENGINE_HELP } from "../../src/sidepanel/engineHelp";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import { PANEL_PORT } from "../../src/shared/messages";

const chromeAny = () => (globalThis as any).chrome;
let conn: PanelConnection | null = null;
let mounted: Awaited<ReturnType<typeof mount>> | null = null;

beforeEach(async () => {
  chromeAny().__reset();
  await chromeAny().storage.local.set({ settings: { ...DEFAULT_SETTINGS, engineUrl: "http://127.0.0.1:9999" } });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  conn = null;
});

/** Mount the panel pinned to tab 7 and deliver `state` the way the hub would. */
async function panel(state: DocState | null, opts: Parameters<typeof installChrome>[0] = {}) {
  const env = installChrome({ tabUrls: { 7: state?.url ?? "https://example.com/compose" }, ...opts });
  conn = createPanelConnection({ pinnedTabId: 7, reconnectDelayMs: 5 });
  mounted = await mount(<App connection={conn} weeklyIntervalMs={60_000} healthPollMs={60_000} />);
  const port = env.lastPort();
  await act(async () => port.emit({ type: "state", tabId: 7, state }));
  await flush();
  const commands = () => port.posted.filter((m) => m.type === "command").map((m) => m.command);
  const push = async (s: DocState | null) => { await act(async () => port.emit({ type: "state", tabId: 7, state: s })); await flush(); };
  return { ...env, port, commands, push, ...mounted };
}

describe("panel connection", () => {
  it("subscribes to the pinned tab, ignores other tabs' state and reconnects after a worker restart", async () => {
    const env = installChrome({ tabUrls: { 7: "https://example.com/" } });
    const c = createPanelConnection({ pinnedTabId: 7, reconnectDelayMs: 5 });
    const seen: (DocState | null)[] = [];
    c.subscribe((s) => seen.push(s.state));
    c.start();
    const p1 = env.lastPort();
    expect(p1.name).toBe(PANEL_PORT);
    expect(p1.posted).toEqual([{ type: "subscribe", tabId: 7 }]);
    p1.emit({ type: "state", tabId: 8, state: docState({ fieldId: "other" }) });
    expect(c.getSnapshot().state).toBeNull();
    p1.emit({ type: "state", tabId: 7, state: docState() });
    expect(c.getSnapshot().state?.fieldId).toBe("f1");
    await flush();
    expect(c.getSnapshot().tabUrl).toBe("https://example.com/");

    expect(c.send({ kind: "recheck" })).toBe(true);
    expect(p1.posted.at(-1)).toEqual({ type: "command", tabId: 7, command: { kind: "recheck" }, requestId: expect.any(Number) });
    const results: unknown[] = [];
    c.onCommandResult((r) => results.push(r));
    p1.drop();
    expect(c.getSnapshot().connected).toBe(false);
    expect(results).toEqual([{ kind: "recheck", ok: false, error: "Lost the connection to Quill. Try again." }]);
    expect(c.send({ kind: "recheck" })).toBe(false);
    await flush(30);
    const p2 = env.lastPort();
    expect(p2).not.toBe(p1);
    expect(p2.posted).toEqual([{ type: "subscribe", tabId: 7 }]);
    expect(c.getSnapshot().connected).toBe(true);
    c.stop();
    expect(p2.disconnect).toHaveBeenCalled();
  });

  it("follows the active tab of its own window when not pinned", async () => {
    const env = installChrome({ activeTab: { id: 3, windowId: 1, url: "https://a.test/" }, tabUrls: { 4: "https://b.test/" } });
    const c = createPanelConnection({ reconnectDelayMs: 5 });
    c.start();
    await flush();
    const port = env.lastPort();
    expect(c.getSnapshot().tabId).toBe(3);
    expect(port.posted).toContainEqual({ type: "subscribe", tabId: 3 });
    env.onActivated.emit({ tabId: 99, windowId: 2 });
    expect(c.getSnapshot().tabId).toBe(3);
    env.onActivated.emit({ tabId: 4, windowId: 1 });
    await flush();
    expect(c.getSnapshot()).toMatchObject({ tabId: 4, tabUrl: "https://b.test/", state: null, received: false });
    expect(port.posted.at(-1)).toEqual({ type: "subscribe", tabId: 4 });
    env.onUpdated.emit(4, { status: "complete" }, { id: 4, url: "https://b.test/next" });
    expect(c.getSnapshot().tabUrl).toBe("https://b.test/next");
    expect(port.posted.at(-1)).toEqual({ type: "subscribe", tabId: 4 });
    c.stop();
    expect(env.onActivated.hasListeners()).toBe(false);
  });
});

describe("side panel UI", () => {
  it("shows the empty state when no field is active", async () => {
    const p = await panel(null);
    expect(textOf(p.$('[data-testid="state-nofield"]'))).toContain(NO_FIELD_TEXT);
    expect(textOf(p.$('[data-testid="host"]'))).toBe("example.com");
    expect(p.$('[data-testid="score"]')!.getAttribute("aria-label")).toBe("Overall score not available yet");
  });

  it("renders header, score, filter counts and cards grouped by category", async () => {
    const p = await panel(docState());
    expect(p.$('[data-testid="score"]')!.getAttribute("aria-label")).toBe("Overall score 72 out of 100");
    expect(textOf(p.$(".sp-score-label"))).toBe("Overall score");
    expect(p.$('[role="tooltip"]')?.textContent).toMatch(/0–100/);
    const pills = p.$$(".sp-pill").map((b) => b.getAttribute("aria-label"));
    expect(pills).toEqual(["All: 5", "Correctness: 2", "Clarity: 1", "Engagement: 1", "Delivery: 1"]);
    expect(p.$$(".sp-group-title").map((h) => h.firstChild!.nextSibling!.textContent)).toEqual(["Correctness", "Clarity", "Engagement", "Delivery"]);
    // Within a group, by position: recieve (2) before teh (10).
    expect(p.$$(".sp-card").map((c) => c.getAttribute("data-sid"))).toEqual(["k1", "k2", "c1", "e1", "d1"]);
    expect(textOf(p.$('[data-sid="k1"] .sp-card-preview'))).toBe("recieve→receive");
    expect(textOf(p.$('[data-sid="d1"] .sp-card-preview'))).toBe("I think→Remove");
    expect(textOf(p.$('[data-testid="fix-all"]'))).toBe("Fix all correctness (2)");
    expect(textOf(p.$(".sp-tab-count"))).toBe("5");
  });

  it("filters by category", async () => {
    const p = await panel(docState());
    await click(p.$$(".sp-pill")[2]); // Clarity
    expect(p.$$(".sp-pill")[2].getAttribute("aria-pressed")).toBe("true");
    expect(p.$$(".sp-card").map((c) => c.getAttribute("data-sid"))).toEqual(["c1"]);
    await click(p.$$(".sp-pill")[0]);
    expect(p.$$(".sp-card")).toHaveLength(5);
    await p.push(docState({ suggestions: sampleSuggestions().filter((s) => s.category !== "engagement") }));
    await click(p.$$(".sp-pill")[3]);
    expect(textOf(p.$(".sp-filter-empty"))).toBe("No engagement suggestions.");
  });

  it("expands a card, highlights it in the page and accepts with an exit animation", async () => {
    const p = await panel(docState());
    const head = p.$('[data-sid="k1"] .sp-card-head')!;
    await act(async () => { head.parentElement!.dispatchEvent(new MouseEvent("mouseenter")); });
    expect(p.commands()).toEqual([{ kind: "focus", suggestionId: "k1" }]);
    await click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(p.$('[data-sid="k1"] .sp-card-body')!.getAttribute("data-open")).toBe("true");
    expect(textOf(p.$('[data-sid="k1"] .sp-message'))).toBe("Message for recieve.");
    expect(textOf(p.$('[data-sid="k1"] s.sp-original'))).toBe("recieve");
    expect(p.$$('[data-sid="k1"] .sp-repl').map(textOf)).toEqual(["receive"]);
    // Hover right after expanding is deduplicated.
    expect(p.commands().filter((c) => c.kind === "focus")).toHaveLength(1);
    await click(p.$('[data-sid="k1"] .sp-accept'));
    expect(p.commands().at(-1)).toEqual({ kind: "apply", suggestionId: "k1", replacementIndex: 0 });
    expect(p.$('[data-sid="k1"]')!.closest(".sp-item")!.classList.contains("is-leaving")).toBe(true);
    expect(p.$$(".sp-pill")[1].getAttribute("aria-label")).toBe("Correctness: 1");
    await flush(LEAVE_MS + 30);
    expect(p.$('[data-sid="k1"]')).toBeNull();
    // The page reports the new state without it: still gone, nothing restored.
    await p.push(docState({ suggestions: sampleSuggestions().filter((s) => s.id !== "k1") }));
    expect(p.$('[data-sid="k1"]')).toBeNull();
    expect(p.$$(".sp-card")).toHaveLength(4);
  });

  it("applies a specific replacement chip and shows 'Remove' for empty replacements", async () => {
    const p = await panel(docState());
    await click(p.$('[data-sid="e1"] .sp-card-head'));
    expect(p.$$('[data-sid="e1"] .sp-repl').map(textOf)).toEqual(["excellent", "great"]);
    await click(p.$$('[data-sid="e1"] .sp-repl')[1]);
    expect(p.commands().at(-1)).toEqual({ kind: "apply", suggestionId: "e1", replacementIndex: 1 });
    await click(p.$('[data-sid="d1"] .sp-card-head'));
    expect(textOf(p.$('[data-sid="d1"] .sp-repl'))).toBe("Remove");
    expect(p.$('[data-sid="d1"] .sp-addword')).toBeNull();
  });

  it("dismisses, adds single words to the dictionary and restores cards when the page refuses", async () => {
    const p = await panel(docState());
    await click(p.$('[data-sid="k2"] .sp-card-head'));
    expect(p.$('[data-sid="k2"] .sp-addword')).not.toBeNull();
    await click(p.$('[data-sid="k2"] .sp-addword'));
    expect(p.commands().at(-1)).toEqual({ kind: "addToDictionary", word: "teh", suggestionId: "k2" });
    await click(p.$('[data-sid="c1"] .sp-card-head'));
    expect(p.$('[data-sid="c1"] .sp-addword')).toBeNull();
    await click(p.$('[data-sid="c1"] .sp-dismiss'));
    expect(p.commands().at(-1)).toEqual({ kind: "dismiss", suggestionId: "c1" });
    await flush(LEAVE_MS + 30);
    expect(p.$('[data-sid="c1"]')).toBeNull();
    // Results arrive in send order: focus (expand k2) ok, then addToDictionary refused.
    expect(p.commands().map((c) => c.kind)).toEqual(["focus", "addToDictionary", "focus", "dismiss"]);
    await act(async () => p.port.emit({ type: "commandResult", ok: true, data: { applied: true } }));
    expect(p.$('[data-sid="c1"]')).toBeNull();
    await act(async () => p.port.emit({ type: "commandResult", ok: false, error: "No active text field." }));
    await flush();
    expect(p.$('[data-sid="c1"]')).not.toBeNull();
    expect(p.$('[data-sid="k2"]')).not.toBeNull();
    expect(textOf(p.$(".sp-toast"))).toBe("No active text field.");
  });

  it("offers full-text 'Improve it'", async () => {
    const p = await panel(docState());
    await click(p.$('[data-testid="improve-all"]'));
    expect(p.commands().at(-1)).toEqual({ kind: "improveAll" });
  });

  it("sends a mute flag when the user chooses 'Never show this again'", async () => {
    const p = await panel(docState());
    await click(p.$('[data-sid="k2"] .sp-card-head'));
    await click(p.$('[data-sid="k2"] [data-testid="never-show"]'));
    expect(p.commands().at(-1)).toEqual({ kind: "dismiss", suggestionId: "k2", mute: true });
  });

  it("matches out-of-order command results to their command by requestId", async () => {
    const p = await panel(docState());
    await click(p.$('[data-sid="c1"] .sp-card-head'));
    await click(p.$('[data-sid="c1"] .sp-dismiss'));
    await flush(LEAVE_MS + 30);
    expect(p.$('[data-sid="c1"]')).toBeNull();
    const sent = p.port.posted.filter((m) => m.type === "command") as { command: { kind: string }; requestId: number }[];
    expect(sent.map((m) => m.command.kind)).toEqual(["focus", "dismiss"]);
    expect(new Set(sent.map((m) => m.requestId)).size).toBe(2);
    // The dismiss fails and answers first; the earlier focus answers later. Without ids the
    // failure would be credited to the focus (no toast, card stays gone).
    await act(async () => p.port.emit({ type: "commandResult", ok: false, error: "No active text field.", requestId: sent[1].requestId }));
    await flush();
    expect(p.$('[data-sid="c1"]')).not.toBeNull();
    expect(textOf(p.$(".sp-toast"))).toBe("No active text field.");
    await act(async () => p.port.emit({ type: "commandResult", ok: true, data: { applied: true }, requestId: sent[0].requestId }));
    await flush();
    expect(p.$('[data-sid="c1"]')).not.toBeNull();
  });

  it("does not toast failed focus (hover) commands", async () => {
    const p = await panel(docState());
    await act(async () => { p.$('[data-sid="k1"]')!.dispatchEvent(new MouseEvent("mouseenter")); });
    await act(async () => p.port.emit({ type: "commandResult", ok: false, error: "Could not establish connection." }));
    await flush();
    expect(textOf(p.$(".sp-toast"))).toBe("");
  });

  it("supports keyboard navigation: arrows/Home/End move, A accepts, D dismisses", async () => {
    const p = await panel(docState());
    const heads = () => p.$$(".sp-card-head");
    expect(heads().map((h) => h.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    heads()[0].focus();
    await key(heads()[0], "ArrowDown");
    expect(document.activeElement).toBe(p.$('[data-sid="k2"] .sp-card-head'));
    await key(document.activeElement, "End");
    expect(document.activeElement).toBe(p.$('[data-sid="d1"] .sp-card-head'));
    await key(document.activeElement, "Home");
    expect(document.activeElement).toBe(p.$('[data-sid="k1"] .sp-card-head'));
    await key(document.activeElement, "a");
    expect(p.commands().at(-1)).toEqual({ kind: "apply", suggestionId: "k1", replacementIndex: 0 });
    expect(document.activeElement).toBe(p.$('[data-sid="k2"] .sp-card-head'));
    await key(document.activeElement, "d");
    expect(p.commands().at(-1)).toEqual({ kind: "dismiss", suggestionId: "k2" });
    expect(document.activeElement).toBe(p.$('[data-sid="c1"] .sp-card-head'));
    await key(document.activeElement, "ArrowUp"); // k1/k2 are leaving: c1 is first now
    expect(document.activeElement).toBe(p.$('[data-sid="c1"] .sp-card-head'));
  });

  it("explains a suggestion with its own explanation or the engine's /explain", async () => {
    const withExpl = sampleSuggestions().map((s) => (s.id === "c1" ? { ...s, explanation: "Shorter is clearer." } : s));
    const p = await panel(docState({ suggestions: withExpl }));
    await click(p.$('[data-sid="c1"] .sp-card-head'));
    await click(p.$('[data-sid="c1"] .sp-learn'));
    const c1Call = p.engineCalls.find((c) => c.kind === "explain" && c.body.suggestion.id === "c1");
    expect(c1Call).toBeTruthy();
    // The engine's answer upgrades the suggestion's own explanation with the
    // labelled why and example rows.
    expect(textOf(p.$('[data-sid="c1"] .sp-explain'))).toBe(
      "Why: Message for in order to.Because “in order to” is misspelled." +
        "Example: I recieve teh letter in order to read it. → I recieve teh letter to read it.",
    );
    await click(p.$('[data-sid="k1"] .sp-card-head'));
    await click(p.$('[data-sid="k1"] .sp-learn'));
    await flush();
    const call = p.engineCalls.find((c) => c.kind === "explain" && c.body.suggestion.id === "k1") as Extract<EngineCall, { kind: "explain" }>;
    expect(call.body.text).toBe(TEXT);
    expect(call.body.suggestion.id).toBe("k1");
    expect(textOf(p.$('[data-sid="k1"] .sp-explain'))).toBe(
      "Why: Message for recieve.Because “recieve” is misspelled." +
        "Example: I recieve teh letter in order to read it. → I receive teh letter in order to read it.",
    );
  });

  it("renders the engine's one-line why and example rows when present", async () => {
    const p = await panel(docState());
    await click(p.$('[data-sid="k1"] .sp-card-head'));
    await click(p.$('[data-sid="k1"] .sp-learn'));
    await flush();
    const why = p.$('[data-sid="k1"] .sp-explain-why');
    const example = p.$('[data-sid="k1"] .sp-explain-example');
    expect(why).toBeTruthy();
    expect(example).toBeTruthy();
    expect(why!.textContent).toBe("Why: Message for recieve.");
    expect(example!.textContent).toBe("Example: I recieve teh letter in order to read it. → I receive teh letter in order to read it.");
    // The paragraph stays between the two labelled rows.
    const box = p.$('[data-sid="k1"] .sp-explain')!;
    expect(box.querySelector("p.sp-explain-why + p")).toBeTruthy();
    expect(box.querySelector("p.sp-explain-example")).toBeTruthy();
  });

  it("fixes all correctness issues with an undo hint, and rechecks on demand", async () => {
    const p = await panel(docState());
    await click(p.$('[data-testid="fix-all"]'));
    expect(p.commands().at(-1)).toEqual({ kind: "fixAll", category: "correctness" });
    expect(textOf(p.$(".sp-hint"))).toBe(UNDO_HINT);
    expect(UNDO_HINT).toBe("Press Ctrl/Cmd+Z in the text box to undo");
    expect(p.$('[data-testid="fix-all"]')).toBeNull();
    await click(p.$(".sp-recheck"));
    expect(p.commands().at(-1)).toEqual({ kind: "recheck" });
    // The page fixed everything: the list turns into the clean state and the undo hint stays.
    await p.push(docState({ suggestions: [], score: 100 }));
    expect(p.$('[data-testid="state-clean"]')).not.toBeNull();
    expect(textOf(p.$(".sp-hint"))).toBe(UNDO_HINT);
  });

  it("offers Undo all while the page says the last batch can be undone", async () => {
    const p = await panel(docState());
    expect(p.$('[data-testid="undo-all-bar"]')).toBeNull();
    await click(p.$('[data-testid="fix-all"]'));
    await p.push(docState({ suggestions: [], score: 100, undoBatch: { id: "b1", count: 2 } }));
    expect(textOf(p.$('[data-testid="undo-all-bar"]'))).toBe("Fixed 2 issuesUndo all");
    await click(p.$('[data-testid="undo-all"]'));
    expect(p.commands().at(-1)).toEqual({ kind: "undoFixAll", batchId: "b1" });
    expect(p.$(".sp-hint")).toBeNull();
    await p.push(docState({ undoBatch: null }));
    expect(p.$('[data-testid="undo-all-bar"]')).toBeNull();
  });

  it("shows suggestions again when an undo brings them back with the same ids", async () => {
    const p = await panel(docState());
    await click(p.$('[data-testid="fix-all"]'));
    // The page drops the fixed suggestions before the hide animation ends...
    await p.push(docState({ suggestions: sampleSuggestions().filter((s) => s.category !== "correctness") }));
    await flush(LEAVE_MS + 40);
    expect(p.$('[data-sid="k1"]')).toBeNull();
    // ...and Ctrl+Z (or Undo all) restores the text, so the same ids return.
    await p.push(docState());
    expect(p.$('[data-sid="k1"]')).not.toBeNull();
    expect(p.$('[data-sid="k2"]')).not.toBeNull();
    expect(textOf(p.$('[data-testid="fix-all"]'))).toContain("(2)");
  });

  it("explains a refused undo and keeps the suggestions visible", async () => {
    const p = await panel(docState({ undoBatch: { id: "b1", count: 1 } }));
    await click(p.$('[data-testid="undo-all"]'));
    const { requestId } = p.port.posted.at(-1);
    await act(async () => p.port.emit({ type: "commandResult", ok: false, error: "The text changed since Fix all.", requestId }));
    expect(textOf(p.$(".sp-toast"))).toBe("The text changed since Fix all.");
    expect(p.$('[data-sid="k1"]')).not.toBeNull();
  });

  it("shows a skeleton while the first check runs, then the clean state", async () => {
    const p = await panel(docState({ status: "checking", suggestions: [], score: null, stats: null, tone: [] }));
    expect(p.$('[data-testid="state-checking"]')).not.toBeNull();
    expect(p.$(".sp-score")!.classList.contains("is-busy")).toBe(true);
    await p.push(docState({ suggestions: [], score: 100 }));
    expect(textOf(p.$('[data-testid="state-clean"]'))).toContain(CLEAN_TEXT);
    await click(p.$('[data-testid="state-clean"] button'));
    expect(p.commands().at(-1)).toEqual({ kind: "recheck" });
  });

  it("keeps the list (no skeleton) while re-checking existing suggestions", async () => {
    const p = await panel(docState({ status: "checking" }));
    expect(p.$('[data-testid="state-checking"]')).toBeNull();
    expect(p.$$(".sp-card")).toHaveLength(5);
    expect((p.$(".sp-recheck") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the offline card from the page's status and from a failed health check", async () => {
    const p = await panel(docState({ status: "offline", suggestions: [], score: null }));
    const card = p.$('[data-testid="state-offline"]');
    expect(textOf(card)).toContain("Quill engine isn’t running");
    expect(textOf(card)).toContain(ENGINE_HELP.command);
    expect(textOf(card)).toContain("http://127.0.0.1:9999");
    expect(textOf(card)).toContain("your writing never leaves it");
    await mounted!.unmount(); mounted = null;

    const offline = (c: EngineCall) => (c.kind === "health" || c.kind === "statsWeekly" ? { ok: false, offline: true, error: "Quill engine is not running." } : defaultEngine(c));
    const q = await panel(null, { engine: offline });
    expect(q.$('[data-testid="state-offline"]')).not.toBeNull();
    await click(q.$('[data-testid="retry"]'));
    expect(q.engineCalls.filter((c) => c.kind === "health").length).toBeGreaterThanOrEqual(2);
    expect(q.$('[data-testid="state-offline"]')).not.toBeNull();
  });

  it("explains a disabled site and turns it back on", async () => {
    await chromeAny().storage.local.set({ settings: { ...DEFAULT_SETTINGS, disabledSites: ["example.com", "other.org"] } });
    const p = await panel(null);
    const card = p.$('[data-testid="state-disabled"]');
    expect(textOf(card)).toContain("Quill is off for example.com");
    await click(p.$('[data-testid="enable-site"]'));
    await flush();
    const stored = (await chromeAny().storage.local.get("settings")).settings;
    expect(stored.disabledSites).toEqual(["other.org"]);
    expect(p.$('[data-testid="state-disabled"]')).toBeNull();
    expect(p.$('[data-testid="state-nofield"]')).not.toBeNull();
  });

  it("shows a page error with a retry", async () => {
    const p = await panel(docState({ status: "error", error: "Engine returned HTTP 500", suggestions: [] }));
    expect(textOf(p.$('[data-testid="state-error"]'))).toContain("Engine returned HTTP 500");
    await click(p.$('[data-testid="state-error"] button'));
    expect(p.commands().at(-1)).toEqual({ kind: "recheck" });
  });

  it("shows the Google Docs banner with the text source and a refresh button", async () => {
    const p = await panel(docState({ mode: "gdocs", source: "Accessibility text layer", url: "https://docs.google.com/document/d/1/edit", host: "docs.google.com" }));
    const banner = p.$('[data-testid="gdocs-banner"]');
    expect(textOf(banner)).toContain("Google Docs mode — suggestions appear here; Accept selects the text in your document and replaces it");
    expect(textOf(banner)).toContain("Accessibility text layer");
    await click(banner!.querySelector("button"));
    expect(p.commands().at(-1)).toEqual({ kind: "recheck" });
  });

  it("renders tone, goals and text stats in Insights; goals save to settings", async () => {
    const p = await panel(docState());
    await click(p.$("#sp-tab-i"));
    expect(p.$("#sp-panel-i")!.hidden).toBe(false);
    const tones = p.$$(".sp-tone");
    expect(tones.map((t) => [...t.children].map((c) => c.textContent).filter((x) => x).join(" "))).toEqual(["💪 Confident 80%", "🙂 Friendly 35%"]);
    expect(tones[0].querySelector('[role="meter"]')!.getAttribute("aria-valuenow")).toBe("80");

    const formality = p.$('[data-goal="formality"]')!;
    expect(formality.querySelector('[aria-checked="true"]')!.getAttribute("data-value")).toBe("neutral");
    await click(formality.querySelector('[data-value="formal"]'));
    await flush();
    expect((await chromeAny().storage.local.get("settings")).settings.goals).toEqual({ audience: "general", formality: "formal", domain: "general", intent: "inform" });
    expect(formality.querySelector('[aria-checked="true"]')!.getAttribute("data-value")).toBe("formal");
    expect(textOf(formality.querySelector(".sp-goal-help"))).toMatch(/Polished/);
    // Arrow keys move within a radiogroup.
    const intent = p.$('[data-goal="intent"] [role="radiogroup"]')!;
    await key(intent.querySelector('[aria-checked="true"]'), "ArrowRight");
    expect((await chromeAny().storage.local.get("settings")).settings.goals.intent).toBe("describe");

    const stat = (id: string) => textOf(p.$(`[data-stat="${id}"] dd`));
    expect(stat("words")).toBe("17");
    expect(stat("reading")).toBe("< 1 min");
    expect(stat("chars")).toBe(String(TEXT.length));
    expect(stat("sentences")).toBe("3");
    // Fallback before the engine sends the additive fields: average sentence
    // length computes locally, the grade band waits for the full check.
    expect(stat("avg-sentence")).toBe(`${Math.round((17 / 3) * 10) / 10} words`);
    expect(stat("grade")).toBe("—");
    expect(textOf(p.$('[data-testid="readability"]'))).toContain("74/100");
    expect(textOf(p.$('[data-testid="readability"]'))).toContain("Fairly easy");
  });

  it("shows the engine's average sentence length and grade band when present", async () => {
    const p = await panel(docState({ stats: { words: 17, readingTimeSec: 5, readability: 74, avgSentenceWords: 5.7, gradeBand: "Grade 7" } }));
    await click(p.$("#sp-tab-i"));
    await flush();
    const stat = (id: string) => textOf(p.$(`[data-stat="${id}"] dd`));
    expect(stat("avg-sentence")).toBe("5.7 words");
    expect(stat("grade")).toBe("Grade 7");
    expect(textOf(p.$('[data-testid="readability"]'))).toContain("about grade 7 level");
  });

  it("renders weekly stats with a category bar chart", async () => {
    const p = await panel(docState());
    await click(p.$("#sp-tab-i"));
    await flush();
    const w = p.$('[data-testid="weekly"]')!;
    const tile = (id: string) => [textOf(w.querySelector(`[data-tile="${id}"] .sp-tile-value`)), textOf(w.querySelector(`[data-tile="${id}"] .sp-tile-label`))];
    expect(tile("words")).toEqual(["1,234", "Words checked"]);
    expect(tile("accepted")).toEqual(["17", "Accepted"]);
    expect(tile("streak")).toEqual(["4 🔥", "Day streak"]);
    const fills = [...w.querySelectorAll<HTMLElement>(".sp-bar-row")].map((r) => [r.dataset.category, r.querySelector<HTMLElement>(".sp-bar-fill")!.style.width, textOf(r.querySelector(".sp-bar-value"))]);
    expect(fills[0]).toEqual(["correctness", "100%", "9"]);
    expect(fills[3][0]).toBe("delivery");
    expect(parseFloat(fills[1][1] as string)).toBeCloseTo(44.44, 1);
    expect(p.engineCalls.filter((c) => c.kind === "statsWeekly")).toHaveLength(1);
  });
});
