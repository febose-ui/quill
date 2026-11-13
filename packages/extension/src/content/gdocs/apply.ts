// Driving Google Docs' own UI to select an occurrence and type over it. The
// canvas can't be edited directly, so:
//   select:  open Find (shortcut on the text-event target, else Edit menu ->
//            Find and replace), search the text, step to the right match,
//            close Find (Docs leaves the match selected)
//   insert:  paste into the text-event iframe (ClipboardEvent + DataTransfer),
//            falling back to execCommand("insertText") in that iframe.
// Every wait is bounded (selectors.ts TIMING); every step reports why it failed.
import { SEL, TIMING } from "./selectors";
import { readSelectionText, textEventTarget } from "./readers";
import { normalizeDocText, parseFindCount, planSelection } from "./text";

export class DocsUiError extends Error {
  constructor(message: string, readonly stage: "find" | "select" | "insert") { super(message); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(fn: () => T | null | undefined | false, timeoutMs: number, everyMs = 40): Promise<T | null> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(everyMs);
  }
}

function visible(el: Element | null): el is HTMLElement {
  if (!el || !(el as HTMLElement).isConnected) return false;
  const st = getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function firstVisible(sel: string, root: ParentNode = document): HTMLElement | null {
  for (const el of Array.from(root.querySelectorAll(sel))) if (visible(el)) return el as HTMLElement;
  return null;
}

/** Closure-library controls act on mousedown/mouseup; plain ones on click. Send the whole sequence. */
function press(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const init: MouseEventInit = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  el.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse" }));
  el.dispatchEvent(new MouseEvent("mousedown", init));
  el.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse" }));
  el.dispatchEvent(new MouseEvent("mouseup", init));
  el.dispatchEvent(new MouseEvent("click", init));
}

function key(target: EventTarget, k: string, code: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}) {
  const view = (target as Node).ownerDocument?.defaultView ?? window;
  const init: KeyboardEventInit = { key: k, code, bubbles: true, cancelable: true, composed: true, view, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, shiftKey: !!mods.shift };
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

type FindUi = {
  kind: "bar" | "dialog";
  input: HTMLInputElement;
  root: HTMLElement;
  count(): { current: number; total: number } | null;
  next(): void;
  close(): Promise<void>;
};

function barUi(): FindUi | null {
  const root = firstVisible(SEL.findBar);
  const input = root?.querySelector<HTMLInputElement>(SEL.findBarInput) ?? null;
  if (!root || !input || !visible(input)) return null;
  return {
    kind: "bar", root, input,
    count: () => parseFindCount(root.querySelector(SEL.findBarCount)?.textContent),
    next() {
      const b = root.querySelector<HTMLElement>(SEL.findBarNext);
      if (b && visible(b)) press(b); else key(input, "Enter", "Enter");
    },
    async close() {
      const b = root.querySelector<HTMLElement>(SEL.findBarClose);
      if (b && visible(b)) press(b); else key(input, "Escape", "Escape");
      await waitFor(() => !visible(root), TIMING.findOpenMs);
      await sleep(TIMING.settleMs);
    },
  };
}

function dialogUi(): FindUi | null {
  const root = firstVisible(SEL.findDialog);
  const input = root ? firstVisible(SEL.findDialogInput, root) as HTMLInputElement | null : null;
  if (!root || !input) return null;
  return {
    kind: "dialog", root, input,
    count: () => parseFindCount(root.querySelector(SEL.findDialogCount)?.textContent),
    next() {
      const b = root.querySelector<HTMLElement>(SEL.findDialogNext);
      if (b && visible(b)) press(b); else key(input, "Enter", "Enter");
    },
    async close() {
      const b = root.querySelector<HTMLElement>(SEL.findDialogClose);
      if (b && visible(b)) press(b); else key(input, "Escape", "Escape");
      await waitFor(() => !visible(root), TIMING.findOpenMs);
      await sleep(TIMING.settleMs);
    },
  };
}

async function openFind(): Promise<FindUi> {
  const open = barUi() ?? dialogUi();
  if (open) return open;
  // 1. The shortcut, sent where Docs listens for keys.
  const t = textEventTarget();
  if (t) {
    try { t.frame.contentWindow?.focus(); t.el.focus(); } catch { /* ignore */ }
    const target = (t.doc.activeElement as HTMLElement | null) ?? t.el;
    key(target, "f", "KeyF", isMac() ? { meta: true } : { ctrl: true });
    const ui = await waitFor(barUi, TIMING.findOpenMs);
    if (ui) return ui;
  }
  // 2. Edit menu -> "Find and replace".
  const menu = document.querySelector<HTMLElement>(SEL.editMenu);
  if (menu) {
    press(menu);
    const item = await waitFor(() => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(SEL.menuItem))) {
        if (visible(el) && SEL.findMenuLabel.test(el.textContent ?? "")) return el;
      }
      return null;
    }, TIMING.menuOpenMs);
    if (item) {
      press(item);
      const ui = await waitFor(() => dialogUi() ?? barUi(), TIMING.menuOpenMs);
      if (ui) return ui;
    } else {
      key(document, "Escape", "Escape");
    }
  }
  throw new DocsUiError("Couldn't open Find in Google Docs.", "find");
}

function setInput(input: HTMLInputElement, value: string) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: value.slice(-1) || "Unidentified" }));
}

/** Type a query and wait for the match counter (if this Find UI has one) to settle. */
async function search(ui: FindUi, query: string): Promise<{ current: number; total: number } | null> {
  setInput(ui.input, "");
  await sleep(30);
  setInput(ui.input, query);
  const first = await waitFor(() => ui.count(), ui.kind === "bar" ? TIMING.findCountMs : TIMING.settleMs * 3);
  await sleep(TIMING.settleMs);
  return ui.count() ?? first;
}

async function stepTo(ui: FindUi, target: number, c: { current: number; total: number }): Promise<boolean> {
  let cur = c.current;
  for (let i = 0; i <= c.total && cur !== target; i++) {
    const before = cur;
    ui.next();
    const nc = await waitFor(() => { const x = ui.count(); return x && x.current !== before ? x : null; }, TIMING.findCountMs);
    if (!nc) return false;
    cur = nc.current;
  }
  return cur === target;
}

const sameText = (a: string, b: string) => normalizeDocText(a).replace(/\s+/g, " ").trim().toLowerCase() === normalizeDocText(b).replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Select [start, end) of `text` in the document. Returns the range that is now
 * selected — either exactly [start, end) or a wider unique window around it —
 * so the caller inserts text.slice(qs, start) + replacement + text.slice(end, qe).
 * When `text` is only part of the document (selection mode) the occurrence
 * plan only applies if Docs' match total agrees with ours.
 */
export async function selectInDocs(text: string, start: number, end: number): Promise<{ qs: number; qe: number; query: string }> {
  const plan = planSelection(text, start, end);
  if (!plan.occurrence && plan.contexts.length === 0) {
    throw new DocsUiError(`Couldn't pin down “${text.slice(start, end)}” uniquely in the document.`, "select");
  }
  const ui = await openFind();
  let picked: { qs: number; qe: number; query: string } | null = null;
  let counterSeen = false;
  let notFound = false;
  try {
    if (plan.occurrence) {
      const c = await search(ui, plan.occurrence.query);
      if (c) counterSeen = true;
      if (c && c.total === 0) notFound = true;
      if (c && c.total === plan.occurrence.total && await stepTo(ui, plan.occurrence.index + 1, c)) {
        picked = { qs: start, qe: end, query: plan.occurrence.query };
      }
    }
    // Windows unique in our text, smallest first. Accept the first one Docs
    // also finds exactly once (or any, when this Find UI shows no counter).
    for (const w of plan.contexts) {
      if (picked || notFound) break;
      const c = await search(ui, w.query);
      if (c) counterSeen = true;
      if (c && c.total === 0) notFound = true;
      else if (!c || (c.total === 1 && c.current === 1)) picked = { qs: w.qs, qe: w.qe, query: w.query };
    }
  } finally {
    await ui.close().catch(() => {});
  }
  if (!picked) {
    throw new DocsUiError(notFound
      ? `Google Docs' Find didn't find “${text.slice(start, end)}”. The document may have changed.`
      : `Couldn't select “${text.slice(start, end)}”: Google Docs found a different number of matches than Quill expected.`, "select");
  }
  // Docs mirrors the selection into the text-event iframe: use it to confirm
  // before anything is typed. With neither a counter nor a mirror, don't risk it.
  const mirrored = await waitFor(() => readSelectionText(), TIMING.settleMs * 4);
  if (mirrored !== null && !sameText(mirrored, picked.query)) {
    throw new DocsUiError(`Google Docs selected “${mirrored.slice(0, 40)}” instead of “${picked.query}”.`, "select");
  }
  if (mirrored === null && !counterSeen) {
    throw new DocsUiError("Couldn't confirm what Google Docs selected.", "select");
  }
  return picked;
}

/**
 * Type `text` over the current Docs selection through the text-event iframe.
 * Returns which mechanism Docs accepted ("paste" = it handled the paste event;
 * "execCommand" = insertText ran). The caller verifies by re-reading the text.
 */
export async function insertIntoDocs(text: string): Promise<"paste" | "execCommand"> {
  const t = textEventTarget();
  if (!t) throw new DocsUiError("Google Docs' text input frame wasn't found.", "insert");
  try { t.frame.contentWindow?.focus(); t.el.focus(); } catch { /* ignore */ }
  const target = (t.doc.activeElement as HTMLElement | null) ?? t.el;
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(ev);
  if (ev.defaultPrevented) { await sleep(TIMING.settleMs); return "paste"; }
  // Not handled: insert as typing. Select the mirrored selection so insertText replaces it.
  const sel = t.doc.getSelection();
  if (sel) {
    const r = t.doc.createRange();
    r.selectNodeContents(t.el);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  let ok = false;
  try { ok = t.doc.execCommand("insertText", false, text); } catch { ok = false; }
  if (!ok) throw new DocsUiError("Google Docs didn't accept the inserted text.", "insert");
  await sleep(TIMING.settleMs);
  return "execCommand";
}

/** Copy to the clipboard (async API, then execCommand("copy")); keeps Docs' focus. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* not focused / not permitted: fall through */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(ta);
  let ok = false;
  try {
    ta.select();
    ok = document.execCommand("copy");
  } catch { ok = false; }
  ta.remove();
  const t = textEventTarget();
  try { t?.frame.contentWindow?.focus(); t?.el.focus(); } catch { /* ignore */ }
  return ok;
}
