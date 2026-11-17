# Extension UI — calm, fast, keyboard-friendly

This document records the LANE 3 (Extension UI) polish pass and the visual
review. Everything here is local-only: no network calls, no model SDK, and the
"AI not connected" disclosure is unchanged wherever a rewrite would appear.

## What changed

- **One type/spacing scale.** `--quill-space-1..5` and `--quill-text-xs..xl`
  custom properties are defined in the side panel and popup stylesheets and in
  the injected card stylesheet (`apps/extension/cards/style.ts`).
- **Dark mode follows the system and is overridable.** `@media
(prefers-color-scheme: dark)` supplies the dark tokens; a local
  `data-quill-theme="light|dark"` attribute on `<html>` overrides it. The popup,
  options page and side panel expose a **Theme: System / Light / Dark** select.
  The preference is stored in `localStorage` only (never uploaded) by
  `apps/extension/cards/theme.ts`, and floating cards inherit the same
  override from the host document.
- **Keyboard accept/dismiss.** Cards keep Escape and gain `1–9` (accept nth
  replacement), `A` (first), `I` (ignore), `E` (ignore everywhere), `D` (add to
  dictionary) and `←/→` (navigate). Shortcuts never fire while the user is
  typing in an input, textarea or contenteditable. Issue cards in the side
  panel support `A`/`I`/`E`; `U` undoes. All controls are real `<button>`s with
  labels and `aria-keyshortcuts`.
- **Ignore everywhere.** A real "Ignore everywhere" button sends the existing
  `ADD_WORD` message with the issue's original text (the local personal
  dictionary is word-based), and removes every matching issue from the panel.
  No message contract was changed.
- **Undo after accept.** Accepting shows a fixed-position toast on the page and
  a reserved undo bar in the side panel. Undo reinserts the issue at its old
  position and emits a reversed `APPLY_REPLACEMENT` message with
  `start = issue.start`, `end = issue.start + value.length`, `value =
issue.original`. See "Shared-file requests" below for the content-script
  support needed to restore the editor text.
- **No layout jumps.** The side-panel summary has a minimum height, changing
  numbers use `font-variant-numeric: tabular-nums`, the issue list keeps a
  minimum height, and the undo bar is always in the DOM (visibility toggled)
  so accepting a fix does not collapse the section below. The floating card is
  absolutely positioned with `contain: layout paint` and never reflows the
  host page. `prefers-reduced-motion` disables the short fade.
- **Focus.** Cards are `role="dialog"`, focusable (`tabindex=-1`) and return
  focus to the previously focused element on close. All Quill surfaces show a
  visible `:focus-visible` ring.

## Visual review (before / after)

Screenshots are saved in [`screenshots/`](screenshots/). The in-app browser was
disconnected in this session, so the pages were rendered from `file://`
previews with macOS Quick Look's WebKit: "before" uses the original stylesheet
from commit `4600fca`, "after" uses the built stylesheet from this branch with
the same representative content. These are real rendered pages, not mockups,
but they are static previews rather than a loaded MV3 extension.

| Surface                  | Before                                                                   | After                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Side panel (light)       | [`sidepanel-before.png`](screenshots/sidepanel-before.png)               | [`sidepanel-after-light.png`](screenshots/sidepanel-after-light.png)                                                                                 |
| Side panel (system dark) | —                                                                        | [`sidepanel-after-system-dark.png`](screenshots/sidepanel-after-system-dark.png)                                                                     |
| Issues list (light)      | [`sidepanel-issues-before.png`](screenshots/sidepanel-issues-before.png) | [`sidepanel-issues-after.png`](screenshots/sidepanel-issues-after.png)                                                                               |
| Issues list (dark)       | —                                                                        | [`sidepanel-issues-after-dark.png`](screenshots/sidepanel-issues-after-dark.png)                                                                     |
| Suggestion card          | —                                                                        | [`suggestion-card-after.png`](screenshots/suggestion-card-after.png), [`suggestion-card-after-dark.png`](screenshots/suggestion-card-after-dark.png) |
| Popup / options          | [`popup-before.png`](screenshots/popup-before.png)                       | [`popup-after.png`](screenshots/popup-after.png)                                                                                                     |

Review notes:

- The popup "before" render is hard to read in dark system mode (headings fade
  into the surface, controls have no explicit colour). The "after" render uses
  tokens for surface, text, border and accent, so light and dark are both
  legible; the new Theme control is visible under **Appearance**.
- The issues "after" render adds the **Ignore everywhere** action and a
  reserved undo bar (`Fixed “receive”. Undo`). Card spacing and severity labels
  are consistent, and the same layout holds in dark mode.
- The floating card now has a defined 288px width, a visible focus ring, a
  keyboard legend and an "Ignore everywhere" action. Its undo toast is fixed
  to the viewport and does not push page content. The "AI not connected" seam
  stays literal in every render.

## Verification

- `pnpm vitest run apps/extension/cards apps/extension/sidepanel
apps/extension/popup apps/extension/e2e/ui-keyboard.test.ts` — 131 passing.
- `pnpm lint` — clean. Typecheck is clean for all files owned by this lane;
  the repository-wide typecheck/test still fail in `apps/mac/**` and
  `packages/core/spell` because `preact`, `nspell` and the dictionary packages
  are not installed in this worktree's `node_modules` (pre-existing, unrelated
  to this lane).

## Shared-file requests for the lead

No shared file was edited. Two contract additions would complete the behaviour:

1. **Undo needs content-script support.** Content currently verifies an
   `APPLY_REPLACEMENT` against a cached checked issue at `[start, end)`; after
   an accept that range holds the replacement, so a reversed message is
   ignored. Please add an `UNDO_REPLACEMENT` message (same fields) that
   verifies the covered text equals `value` and splices in `issue.original`
   before dispatching `input`. Until then, all UI state is restored locally and
   the reversed message is emitted but not applied to the editor.
2. **Rule-wide suppression.** `ADD_WORD` covers spelling-style issues. A
   `{ type: 'IGNORE_RULE'; ruleId: string }` message plus persisted suppression
   would make "Ignore everywhere" apply to grammar/style rules too.

Owner: LANE 3 — Extension UI (`wt/ui-cards`).
