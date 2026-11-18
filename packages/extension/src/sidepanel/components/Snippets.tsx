import type { Snippet } from "../../shared/settings";
import type { PanelCommand } from "../../shared/messages";

/** The side panel's snippet list: one click inserts at the caret of the
 * active field (the typing path — `;shortcut` expansion — lives in the
 * content module). Hidden entirely until the user saves a snippet. */
export function SnippetsCard({ snippets, hasField, send }: { snippets: Snippet[]; hasField: boolean; send: (cmd: PanelCommand) => boolean }) {
  if (snippets.length === 0) return null;
  const withShortcut = snippets.some((s) => s.shortcut);
  return (
    <section class="sp-section" aria-labelledby="sp-snip-h" data-testid="snippets">
      <h2 class="sp-section-title" id="sp-snip-h">Snippets</h2>
      <p class="q-faint sp-section-blurb">
        Click to insert at the caret{withShortcut ? " — or type its ;shortcut and a space in the field." : "."}
      </p>
      <div class="sp-snips" role="list">
        {snippets.map((s) => (
          <button key={s.id} type="button" role="listitem" class="q-btn q-btn-ghost sp-snip" data-testid="snip-insert" data-id={s.id}
            title={s.text.slice(0, 300)}
            disabled={!hasField}
            onClick={() => send({ kind: "insertText", text: s.text })}>
            <span class="sp-snip-name">{s.name}</span>
            {s.shortcut && <code class="sp-snip-sc">;{s.shortcut}</code>}
          </button>
        ))}
      </div>
    </section>
  );
}
