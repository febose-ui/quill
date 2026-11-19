// Auto-correct module: applies matchAutoCorrect through the editing pipeline
// the instant a curated typo completes. Local and deterministic — no engine
// round trip, works offline, one Undo away. Names and unknown words are
// never touched; the panel's underlines (engine suggestions) remain the
// source of truth for everything debatable.
import type { ContentContext, ContentController } from "../context";
import { quickEdit } from "../adapters/quickEdit";
import { matchAutoCorrect, matchDoubleSpace } from "./table";

export function startAutoCorrect(ctx: ContentContext): ContentController {
  let enabled = ctx.settings.autoCorrect !== false;
  /** Our own edit emits an input event; swallow it once. */
  let applying = false;

  const onInput = (e: Event) => {
    if (applying || !enabled || !ctx.active) return;
    if (e instanceof InputEvent && e.isComposing) return;
    // Open shadow roots retarget input events to the host; the real target is
    // first in the composed path. Never react to Quill's own UI either way.
    const path = (e.composedPath?.() ?? []) as EventTarget[];
    if (path.some((n) => n instanceof Element && n.tagName === "QUILL-ROOT")) return;
    const target = (path[0] ?? e.target) instanceof Element ? ((path[0] ?? e.target) as Element) : null;
    const session = ctx.sessionFor(target);
    if (!session) return;

    const a = session.adapter;
    a.read();
    const sel = a.getSelection();
    if (!sel) return;
    const head = a.text.slice(0, sel.end);
    const hit = matchDoubleSpace(head) ?? matchAutoCorrect(head);
    if (!hit) return;
    // Search boxes are queries, not prose: no forced capitalization there
    // (curated typo fixes and space collapse still apply).
    if (hit.kind === "case" && a.kind === "input" && (a.el.getAttribute("type") ?? "").toLowerCase() === "search") return;

    // The caret goes back where the writer was — after the boundary that
    // triggered us, adjusted for the length change.
    const caret = sel.end + (hit.replacement.length - (hit.end - hit.start));
    applying = true;
    let applied = false;
    try {
      applied = quickEdit(a, hit.start, hit.end, hit.replacement, caret);
    } finally {
      applying = false;
    }
    if (applied) session.recheck();
  };

  document.addEventListener("input", onInput, true);

  return {
    onSettings(s) {
      enabled = s.autoCorrect !== false;
    },
    destroy() {
      document.removeEventListener("input", onInput, true);
    },
  };
}

