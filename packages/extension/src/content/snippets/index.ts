// Snippets module: expands a user's `;shortcut` (or `:shortcut`) in any managed
// text field the moment the boundary after it is typed, using the same
// undo-preserving editing pipeline as every other Quill edit. Inserting from
// the side panel goes through the existing insertText panel command instead —
// this module only owns the typing path.
import type { ContentContext, ContentController } from "../context";
import { quickEdit } from "../adapters/quickEdit";
import { snippetShortcuts } from "../../shared/settings";
import { flattenForInput } from "../rewrite/ranges";
import { matchSnippetTrigger } from "./expansion";

export function startSnippets(ctx: ContentContext): ContentController {
  let shortcuts = snippetShortcuts(ctx.settings);
  /** Our own edit emits an input event; swallow it once. */
  let applying = false;

  const onInput = (e: Event) => {
    if (applying || !ctx.active || shortcuts.size === 0) return;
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
    const hit = matchSnippetTrigger(a.text.slice(0, sel.end), shortcuts);
    if (!hit) return;

    const text = a.kind === "input" ? flattenForInput(hit.text) : hit.text;
    // The caret goes back after the boundary that triggered the expansion,
    // adjusted for the length change, so continued typing appends after the
    // snippet text — never inside the boundary space.
    const caret = sel.end + (text.length - (hit.end - hit.start));
    applying = true;
    let applied = false;
    try {
      applied = quickEdit(a, hit.start, hit.end, text, caret);
      // Multi-line text in a rich field cannot be applied synchronously; fall
      // back to the adapter's transactional (button-style) ladder.
      if (!applied && a.kind === "contenteditable" && text.includes("\n")) {
        void session.adapter
          .replaceRange(hit.start, hit.end, text)
          .then((ok) => {
            applying = false;
            if (ok) {
              try { session.adapter.select(caret, caret); } catch { /* selection not restorable */ }
              session.recheck();
            }
          })
          .catch(() => {
            applying = false;
          });
        return;
      }
    } finally {
      applying = false;
    }
    if (applied) session.recheck();
  };

  document.addEventListener("input", onInput, true);

  return {
    onSettings(s) {
      shortcuts = snippetShortcuts(s);
    },
    destroy() {
      document.removeEventListener("input", onInput, true);
    },
  };
}

