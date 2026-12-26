// Snippets module: expands a user's `;shortcut` (or `:shortcut`) in any managed
// text field the moment the boundary after it is typed, using the same
// undo-preserving editing pipeline as every other Quill edit. Inserting from
// the side panel goes through the existing insertText panel command instead —
// this module only owns the typing path.
import type { ContentContext, ContentController } from "../context";
import { onTyped, quickEdit } from "../adapters/quickEdit";
import { snippetShortcuts } from "../../shared/settings";
import { flattenForInput } from "../rewrite/ranges";
import { matchSnippetTrigger } from "./expansion";

export function startSnippets(ctx: ContentContext): ContentController {
  let shortcuts = snippetShortcuts(ctx.settings);

  const stop = onTyped(ctx, (session) => {
    if (shortcuts.size === 0) return;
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
    if (quickEdit(a, hit.start, hit.end, text, caret)) {
      session.recheck();
      return;
    }
    // Multi-line text in a rich field cannot be applied synchronously; fall
    // back to the adapter's transactional (button-style) ladder.
    if (a.kind === "contenteditable" && text.includes("\n")) {
      void a.replaceRange(hit.start, hit.end, text).then((ok) => {
        if (!ok) return;
        try { a.select(caret, caret); } catch { /* selection not restorable */ }
        session.recheck();
      }).catch(() => {});
    }
  });

  return {
    onSettings(s) {
      shortcuts = snippetShortcuts(s);
    },
    destroy: stop,
  };
}
