// Snippet shortcut expansion — the typing half of Quill's snippets (the
// Grammarly text-expansion counterpart). Pure, testable matching: the wiring
// lives in index.ts.

/** A matched, just-completed `;shortcut` token and the text it expands to. */
export type SnippetExpansion = {
  /** Span of the token itself (sigil included), excluding the boundary. */
  start: number;
  end: number;
  text: string;
  shortcut: string;
};

/** `;thanks ` / `:addr\n` — a sigil token ended by a just-typed boundary. */
const TRIGGER = /([:;])([a-z0-9][a-z0-9_-]{0,23})\s$/i;

/** Characters that may legitimately sit right before the sigil. A letter
 * before it (emails, URLs, "a;b") never triggers. */
const LEAD_OK = /^[\s(["'„—–-]?$/;

/**
 * Does the text before the caret end with a `;shortcut` whose boundary was
 * just typed? `shortcuts` maps the bare lowercase shortcut to its text.
 * Returns the span to replace (token only — the boundary character stays).
 */
export function matchSnippetTrigger(
  head: string,
  shortcuts: ReadonlyMap<string, string>,
): SnippetExpansion | null {
  const m = TRIGGER.exec(head);
  if (!m) return null;
  const sigilStart = m.index;
  // Reject mid-word sigils ("user@example;foo " must not trigger).
  if (sigilStart > 0 && !LEAD_OK.test(head[sigilStart - 1] ?? "")) return null;
  const shortcut = m[2].toLowerCase();
  const text = shortcuts.get(shortcut);
  if (text === undefined) return null;
  return { start: sigilStart, end: sigilStart + m[0].length - 1, text, shortcut };
}
