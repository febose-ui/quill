// Google Docs sidebar mode (top frame of docs.google.com/document/* only).
// Docs paints text on <canvas>, so there are no inline underlines here: this
// module reads the document text (readers.ts), checks it with the engine
// (/check/fast then /check, only when the text changed), publishes DocState
// with mode "gdocs" for the side panel, and carries out the panel's commands by
// driving Docs' own Find + paste (apply.ts). A small in-page badge shows the
// count and opens the side panel.
import css from "./gdocs.css?inline";
import { engine } from "../../shared/client";
import { CATEGORY_META, worstCategory } from "../../shared/categories";
import type { AiWritingResult, Category, CheckRequest, CheckStats, Suggestion, Tone } from "../../shared/contract";
import { emptyCounts, type DocState, type DocStatus, type PanelCommand } from "../../shared/messages";
import { addToDictionary, inDictionary, type Settings } from "../../shared/settings";
import { diffText, shiftSuggestions, validSuggestions } from "../adapters/diff";
import type { ContentContext, ContentController } from "../context";
import { UNDO_ALL_MS, type BatchEdit } from "../inline/batch";
import { copyText, DocsUiError, insertIntoDocs, selectInDocs } from "./apply";
import { readDomText, readExport, readSelectionText, SOURCE_LABEL, textEventTarget, type SourceKind } from "./readers";
import { MAX_CHECK_CHARS, TIMING } from "./selectors";
import { contextKey, docTitle, relocate, truncateForCheck, verifyReplacement } from "./text";

type Acquired =
  | { kind: SourceKind; text: string; note?: string }
  | { kind: null; message: string };

/**
 * The last "Fix all". Each edit's offsets are in the text as it stood when that
 * edit was made, so undoing them last to first needs no arithmetic.
 */
type Batch = { id: string; before: string; after: string; edits: BatchEdit[] };

const ENGINE_RETRY_MS = 10000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errMsg = (e: unknown) => String((e as Error)?.message ?? e);

export function startGoogleDocs(ctx: ContentContext): ContentController {
  const fieldId = `gdocs-${Math.random().toString(36).slice(2, 10)}`;
  let destroyed = false;

  // ---- what was read
  let source: SourceKind | null = null;
  /** Full text of the last read (before truncation). */
  let fullText = "";
  /** Text the suggestions index into (fullText, possibly truncated). */
  let text = "";
  let truncatedFrom = 0;
  let readNote: string | undefined;
  let exportError: string | null = null;
  let exportBlockedUntil = 0;
  let lastExportAt = 0;
  let lastActivity = Date.now();

  // ---- check results
  let suggestions: Suggestion[] = [];
  let score: number | null = null;
  let tone: Tone[] = [];
  let stats: CheckStats | null = null;
  let aiWriting: AiWritingResult | null = null;
  let categoryScores: Record<Category, number> | null = null;
  let status: DocStatus = "idle";
  let engineError: string | undefined;
  let opError: string | undefined;
  let checkedText: string | null = null;
  let engineRetryAt = 0;
  let seq = 0;
  const dismissed = new Set<string>();

  // ---- undoing a batch
  let lastBatch: Batch | null = null;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  let batchCounter = 0;

  // ---- scheduling
  let busy = false;
  let reading: Promise<void> | null = null;
  let checkTimer: ReturnType<typeof setTimeout> | null = null;
  let activityTimer: ReturnType<typeof setTimeout> | null = null;
  let opChain: Promise<unknown> = Promise.resolve();

  // ------------------------------------------------------------------ state
  function counts() {
    const c = emptyCounts();
    for (const s of suggestions) c[s.category]++;
    return c;
  }

  function buildState(): DocState {
    const label = source ? SOURCE_LABEL[source] : "Not readable";
    const extra = truncatedFrom ? ` — first ${text.length.toLocaleString("en-US")} of ${truncatedFrom.toLocaleString("en-US")} characters` : "";
    return {
      fieldId,
      mode: "gdocs",
      url: location.href,
      host: location.hostname,
      title: docTitle(document.title),
      text,
      suggestions,
      score,
      tone,
      counts: counts(),
      stats,
      aiWriting,
      categoryScores,
      status,
      error: opError ?? engineError ?? readNote,
      source: label + extra,
      undoBatch: lastBatch && fullText !== lastBatch.before ? { id: lastBatch.id, count: lastBatch.edits.length } : null,
      updatedAt: Date.now(),
    };
  }

  function publish() {
    if (destroyed) return;
    ctx.publishState(buildState());
    renderBadge();
  }

  function keep(list: Suggestion[], t: string): Suggestion[] {
    return validSuggestions(list, t).filter((s) => !inDictionary(ctx.settings, s.original) && !dismissed.has(contextKey(t, s.start, s.end)));
  }

  // ------------------------------------------------------------------ reading
  function selectionNote(): string {
    return `Only the selected text is being checked — ${exportError ?? "Google Docs doesn't expose this document's text."} Select a different part to check it.`;
  }

  async function acquire(force: boolean): Promise<Acquired | null> {
    const dom = readDomText();
    if (dom) return { kind: dom.kind, text: dom.text };

    const now = Date.now();
    const exportDue = force || (now >= exportBlockedUntil && (
      source !== "export"
      || now - lastActivity < TIMING.exportActiveWindowMs
      || (document.hasFocus() && now - lastExportAt > TIMING.exportIdleRefreshMs)));
    if (exportDue) {
      lastExportAt = now;
      const r = await readExport();
      if (r.ok) { exportError = null; return { kind: "export", text: r.text }; }
      exportError = r.error;
      exportBlockedUntil = Date.now() + (r.offline ? TIMING.exportRetryAfterOfflineMs : TIMING.exportRetryAfterFailMs);
      // A transient failure keeps the last good export on screen.
      if (r.offline && source === "export") return { kind: "export", text: fullText, note: `Couldn't refresh the document text: ${r.error}` };
    } else if (source === "export") {
      return null;
    }

    const sel = readSelectionText();
    if (sel) return { kind: "selection", text: sel, note: selectionNote() };
    // Selection collapsed (e.g. after a fix was applied): keep checking the last selection.
    if (source === "selection" && fullText) return { kind: "selection", text: fullText, note: selectionNote() };
    return {
      kind: null,
      message: `Quill can't read this document: ${exportError ?? "Google Docs doesn't expose its text."} Select text in the document to check just that part.`,
    };
  }

  function onText(kind: SourceKind, full: string, note?: string) {
    const { text: t, truncated } = truncateForCheck(full, MAX_CHECK_CHARS);
    const sourceChanged = kind !== source;
    source = kind;
    fullText = full;
    truncatedFrom = truncated ? full.length : 0;
    readNote = note;
    if (t !== text) {
      const d = sourceChanged ? null : diffText(text, t);
      suggestions = keep(d ? shiftSuggestions(suggestions, d, t) : suggestions, t);
      text = t;
      if (!sourceChanged) opError = undefined;
    }
    publish();
    if (t !== checkedText) scheduleCheck(250);
  }

  function readNow(force = false): Promise<void> {
    if (destroyed) return Promise.resolve();
    if (reading) return force ? reading.then(() => readNow(true)) : reading;
    reading = (async () => {
      try {
        const r = await acquire(force);
        if (destroyed || !r) return;
        if (r.kind === null) {
          source = null; fullText = ""; text = ""; truncatedFrom = 0;
          suggestions = []; score = null; tone = []; stats = null; aiWriting = null; categoryScores = null; checkedText = null;
          status = "error"; readNote = r.message;
          publish();
          return;
        }
        onText(r.kind, r.text, r.note);
      } finally {
        reading = null;
      }
    })();
    return reading;
  }

  // ------------------------------------------------------------------ checking
  function scheduleCheck(ms: number) {
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(() => { checkTimer = null; void runCheck(); }, ms);
  }

  async function runCheck(): Promise<void> {
    if (destroyed || source === null) return;
    const t = text;
    if (t === checkedText) return;
    if (!t.trim()) {
      suggestions = []; score = null; tone = []; stats = null; aiWriting = null; categoryScores = null; engineError = undefined;
      status = "ok"; checkedText = t;
      publish();
      return;
    }
    const wait = engineRetryAt - Date.now();
    if (wait > 0) { scheduleCheck(wait); return; }
    const my = ++seq;
    const s = ctx.settings;
    const body: CheckRequest = { text: t, language: s.language, dictionary: s.dictionary };
    status = "checking";
    publish();
    const stale = () => destroyed || my !== seq || text !== t;
    const fail = (r: { error: string; offline?: boolean }) => {
      status = r.offline ? "offline" : "error";
      engineError = r.error;
      engineRetryAt = Date.now() + ENGINE_RETRY_MS;
      publish();
      scheduleCheck(ENGINE_RETRY_MS);
    };
    const fast = await engine({ kind: "checkFast", body });
    if (stale()) return;
    if (!fast.ok) { fail(fast); return; }
    engineError = undefined;
    suggestions = keep(fast.data.suggestions, t);
    publish();
    const full = await engine({ kind: "check", body: { ...body, goals: s.goals } });
    if (stale()) return;
    if (!full.ok) { fail(full); return; }
    suggestions = keep(full.data.suggestions, t);
    score = full.data.score;
    tone = full.data.tone;
    stats = full.data.stats;
    aiWriting = full.data.aiWriting ?? null;
    categoryScores = full.data.categoryScores ?? null;
    status = "ok";
    checkedText = t;
    publish();
  }

  async function checkNow() {
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    engineRetryAt = 0;
    await runCheck();
  }

  // ------------------------------------------------------------------ activity
  function markActivity() {
    lastActivity = Date.now();
    if (busy) return;
    if (activityTimer) clearTimeout(activityTimer);
    activityTimer = setTimeout(() => { activityTimer = null; if (!busy) void readNow(); }, TIMING.activityReadMs);
  }
  const ACTIVITY_EVENTS = ["keydown", "input", "paste", "cut", "drop", "mouseup", "compositionend"] as const;
  for (const ev of ACTIVITY_EVENTS) document.addEventListener(ev, markActivity, true);

  // The text-event iframe can be (re)created by Docs: follow it.
  let watchedDoc: Document | null = null;
  const mirrorObserver = new MutationObserver(() => markActivity());
  function watchTextEventFrame() {
    const t = textEventTarget();
    if (!t || t.doc === watchedDoc) return;
    if (watchedDoc) for (const ev of ACTIVITY_EVENTS) watchedDoc.removeEventListener(ev, markActivity, true);
    watchedDoc = t.doc;
    for (const ev of ACTIVITY_EVENTS) t.doc.addEventListener(ev, markActivity, true);
    mirrorObserver.disconnect();
    mirrorObserver.observe(t.doc.body, { childList: true, subtree: true, characterData: true });
  }

  function tick() {
    if (destroyed) return;
    watchTextEventFrame();
    if (busy) return;
    const recent = Date.now() - lastActivity < TIMING.exportActiveWindowMs;
    if (source !== null && !recent && (document.hidden || !document.hasFocus())) return;
    void readNow();
  }
  const interval = setInterval(tick, TIMING.pollMs);

  // ------------------------------------------------------------------ commands
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = opChain.then(async () => {
      busy = true;
      try { return await fn(); } finally { busy = false; }
    });
    opChain = run.catch(() => {});
    return run;
  }

  /** The text to locate a suggestion in, freshly read where possible. */
  async function freshText(): Promise<{ kind: SourceKind | null; text: string }> {
    const dom = readDomText();
    if (dom) return { kind: dom.kind, text: dom.text };
    if (source === "export") {
      const r = await readExport();
      if (r.ok) return { kind: "export", text: r.text };
    }
    return { kind: source, text: fullText };
  }

  /** Re-read until the replacement shows up. Resolves the new text, false, or null (can't verify). */
  async function verify(kind: SourceKind | null, before: string, qs: number, qe: number, insertion: string): Promise<string | false | null> {
    if (kind === "dom-annotated" || kind === "dom-legacy") {
      const t0 = Date.now();
      while (Date.now() - t0 < TIMING.verifyDomMs) {
        const d = readDomText();
        if (d && verifyReplacement(before, d.text, qs, qe, insertion)) return d.text;
        await sleep(150);
      }
      return false;
    }
    if (kind === "export") {
      const t0 = Date.now();
      while (Date.now() - t0 < TIMING.verifyExportMs) {
        const r = await readExport();
        if (r.ok && verifyReplacement(before, r.text, qs, qe, insertion)) return r.text;
        await sleep(TIMING.verifyExportEveryMs);
      }
      return false;
    }
    return null;
  }

  function findSuggestion(id: string): Suggestion {
    const s = suggestions.find((x) => x.id === id);
    if (!s) throw new Error("That suggestion is no longer current — the document was re-checked.");
    return s;
  }

  function setBatch(b: Batch | null) {
    lastBatch = b;
    if (batchTimer) clearTimeout(batchTimer);
    batchTimer = b ? setTimeout(() => { setBatch(null); publish(); }, UNDO_ALL_MS) : null;
  }

  /** `log` collects the edit when Docs' text confirmed it. */
  async function applyOne(s: Suggestion, replacementIndex: number, copyOnFail: boolean, log?: { edits: BatchEdit[]; before?: string; after?: string }) {
    const replacement = s.replacements[replacementIndex];
    if (replacement === undefined) throw new Error("This suggestion has no replacement to apply.");
    const fresh = await freshText();
    const loc = relocate(text, fresh.text, s);
    if (!loc) {
      void readNow(true);
      throw new Error(`“${s.original}” isn't in the document any more.`);
    }
    const base = fresh.text;
    const failWith = async (why: string, insertion: string, selected: boolean): Promise<never> => {
      let msg: string;
      if (!copyOnFail) msg = `Couldn't apply “${replacement}” automatically (${why})`;
      else if (await copyText(insertion)) {
        msg = selected
          ? "Couldn't apply automatically — the text is copied, paste it over the highlighted words."
          : `Couldn't apply automatically — the text is copied; select “${s.original}” in the document and paste over it.`;
      } else {
        msg = `Couldn't apply automatically — replace “${s.original}” with “${replacement}” by hand.`;
      }
      opError = copyOnFail ? `${msg} (${why})` : msg;
      publish();
      throw new Error(opError);
    };

    let picked: { qs: number; qe: number };
    try {
      picked = await selectInDocs(base, loc.start, loc.end);
    } catch (e) {
      return failWith(errMsg(e), replacement, false);
    }
    const insertion = base.slice(picked.qs, loc.start) + replacement + base.slice(loc.end, picked.qe);
    let method: string;
    try {
      method = await insertIntoDocs(insertion);
    } catch (e) {
      return failWith(errMsg(e), insertion, true);
    }
    const after = await verify(fresh.kind, base, picked.qs, picked.qe, insertion);
    if (after === false) {
      return failWith("the document text didn't change", insertion, true);
    }
    opError = undefined;
    void engine({ kind: "statsEvent", body: { type: "accepted", category: s.category } });
    // Show the edit right away; the check that follows brings fresh suggestions.
    const newText = after ?? base.slice(0, picked.qs) + insertion + base.slice(picked.qe);
    if (log && after !== null) {
      log.before ??= base;
      log.after = after;
      log.edits.push({ start: loc.start, end: loc.end, original: base.slice(loc.start, loc.end), replacement });
    }
    suggestions = suggestions.filter((x) => x.id !== s.id);
    onText(fresh.kind ?? source ?? "selection", newText, readNote);
    return { applied: true, verified: after !== null, method };
  }

  async function focusOne(s: Suggestion) {
    const fresh = await freshText();
    const loc = relocate(text, fresh.text, s);
    if (!loc) throw new Error(`“${s.original}” isn't in the document any more.`);
    try {
      await selectInDocs(fresh.text, loc.start, loc.end);
    } catch (e) {
      if (e instanceof DocsUiError) throw new Error(`Couldn't highlight it in the document: ${e.message}`);
      throw e;
    }
    return { selected: true };
  }

  async function fixAll(category: Suggestion["category"]) {
    const list = suggestions.filter((s) => s.category === category && s.replacements.length > 0);
    let applied = 0;
    const errors: string[] = [];
    const log: { edits: BatchEdit[]; before?: string; after?: string } = { edits: [] };
    for (const s0 of list) {
      // Suggestions shift as fixes land; find the same one again by id or by text.
      const s = suggestions.find((x) => x.id === s0.id) ?? suggestions.find((x) => x.original === s0.original && x.category === category);
      if (!s) continue;
      try { await applyOne(s, 0, false, log); applied++; } catch (e) { errors.push(errMsg(e)); }
    }
    if (applied) {
      // Docs' Find has to locate each fix again, so none of them can be empty.
      const undoable = log.edits.length === applied && log.edits.every((e) => e.replacement.trim());
      setBatch(undoable && log.before !== undefined && log.after !== undefined
        ? { id: `d${++batchCounter}`, before: log.before, after: log.after, edits: log.edits }
        : null);
      publish();
    }
    if (errors.length) {
      opError = `Fixed ${applied} of ${list.length}. ${errors[0]}`;
      publish();
      if (!applied) throw new Error(opError);
    }
    return { applied, failed: errors.length };
  }

  async function undoFixAll(batchId: string) {
    const b = lastBatch;
    if (!b || b.id !== batchId) throw new Error("That can no longer be undone here. Press Ctrl/Cmd+Z in the document instead.");
    const fresh = await freshText();
    if (fresh.text !== b.after) {
      throw new Error("The document changed since Fix all, so nothing was undone. Press Ctrl/Cmd+Z in the document instead.");
    }
    setBatch(null);
    let current = b.after;
    let undone = 0;
    try {
      for (const e of [...b.edits].reverse()) {
        const end = e.start + e.replacement.length;
        const { qs, qe } = await selectInDocs(current, e.start, end);
        const insertion = current.slice(qs, e.start) + e.original + current.slice(end, qe);
        await insertIntoDocs(insertion);
        const after = await verify(fresh.kind, current, qs, qe, insertion);
        if (!after) throw new Error("the document text didn't change");
        current = after;
        undone++;
      }
    } catch (e) {
      opError = `Quill undid ${undone} of ${b.edits.length} fixes. Press Ctrl/Cmd+Z in the document for the rest. (${errMsg(e)})`;
      throw new Error(opError);
    } finally {
      onText(fresh.kind ?? source ?? "selection", current, readNote);
    }
    return { undone };
  }

  function handleCommand(cmd: PanelCommand): Promise<unknown> | undefined {
    switch (cmd.kind) {
      case "apply":
        return exclusive(() => applyOne(findSuggestion(cmd.suggestionId), cmd.replacementIndex ?? 0, true));
      case "focus":
        return exclusive(() => focusOne(findSuggestion(cmd.suggestionId)));
      case "fixAll":
        return exclusive(() => fixAll(cmd.category));
      case "undoFixAll":
        return exclusive(() => undoFixAll(cmd.batchId));
      case "dismiss":
        return exclusive(async () => {
          const s = findSuggestion(cmd.suggestionId);
          dismissed.add(contextKey(text, s.start, s.end));
          suggestions = suggestions.filter((x) => x.id !== s.id);
          publish();
          void engine({ kind: "statsEvent", body: { type: "dismissed", category: s.category } });
          return { dismissed: true };
        });
      case "addToDictionary":
        return exclusive(async () => {
          await addToDictionary(cmd.word);
          const w = cmd.word.trim().toLowerCase();
          suggestions = suggestions.filter((s) => s.original.trim().toLowerCase() !== w && s.id !== cmd.suggestionId);
          publish();
          return { added: cmd.word };
        });
      case "recheck":
        return exclusive(async () => {
          checkedText = null;
          exportBlockedUntil = 0;
          opError = undefined;
          await readNow(true);
          await checkNow();
          return { checked: true, source };
        });
      case "getSelectionText":
        return Promise.resolve({ text: readSelectionText() ?? "" });
      case "insertText":
        return exclusive(async () => {
          const method = await insertIntoDocs(cmd.text);
          lastActivity = Date.now();
          setTimeout(() => void readNow(true), TIMING.activityReadMs);
          return { inserted: true, method };
        });
    }
    return undefined;
  }

  // ------------------------------------------------------------------ badge
  let badge: HTMLButtonElement | null = null;
  function renderBadge() {
    if (destroyed) return;
    if (!ctx.settings.showBadge) { badge?.remove(); badge = null; return; }
    if (!badge) {
      ctx.ui.addStyle("gdocs", css);
      badge = document.createElement("button");
      badge.className = "qg-badge";
      badge.type = "button";
      badge.addEventListener("click", async () => {
        const ok = await ctx.openSidePanel();
        if (!ok && badge) {
          badge.dataset.hint = "1";
          setTimeout(() => { if (badge) delete badge.dataset.hint; }, 2600);
        }
      });
      badge.innerHTML = `<span class="qg-dot"></span><span class="qg-count"></span><span class="qg-hint">Press Alt+Shift+Q to open the Quill sidebar</span>`;
      ctx.ui.floating.appendChild(badge);
    }
    const n = suggestions.length;
    const worst = worstCategory(suggestions);
    badge.dataset.status = status;
    badge.style.setProperty("--qg-color", worst ? CATEGORY_META[worst].color : "var(--q-accent)");
    badge.querySelector(".qg-count")!.textContent = status === "error" && !text ? "!" : String(n);
    const what = n === 1 ? "1 suggestion" : `${n} suggestions`;
    badge.title = status === "error" && !text ? `Quill: ${readNote ?? engineError ?? "can't read this document"}` : `Quill: ${what} — open the sidebar`;
    badge.setAttribute("aria-label", badge.title);
  }

  // ------------------------------------------------------------------ start
  watchTextEventFrame();
  void readNow(true);

  return {
    handleCommand,
    republish: publish,
    onSettings(_s: Settings) {
      checkedText = null;
      suggestions = keep(suggestions, text);
      publish();
      scheduleCheck(100);
    },
    destroy() {
      destroyed = true;
      clearInterval(interval);
      if (checkTimer) clearTimeout(checkTimer);
      if (batchTimer) clearTimeout(batchTimer);
      if (activityTimer) clearTimeout(activityTimer);
      for (const ev of ACTIVITY_EVENTS) document.removeEventListener(ev, markActivity, true);
      if (watchedDoc) for (const ev of ACTIVITY_EVENTS) watchedDoc.removeEventListener(ev, markActivity, true);
      mirrorObserver.disconnect();
      badge?.remove();
      badge = null;
    },
  };
}
