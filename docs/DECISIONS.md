# Technical decisions — Quill v2

This record covers task 11 (Google Docs support). Other subsystem decisions may
be appended by their owners. It is a design record, not a user-facing doc.

## Google Docs support (task 11)

### Problem

Google Docs does not put the document text in editable DOM nodes: it paints
glyphs onto `<canvas>` tiles and keeps only a hidden input sink for typing. The
generic content script underlines issues by measuring DOM ranges and drawing an
overlay, so in Docs it finds nothing to underline. At the same time the v2
contract forbids all network calls at runtime (SPEC §2.1), all AI/model code
except the null seam (§2.2–2.3), and any mutation of the user's text.

The question is therefore: what is the best **offline** way to check a Docs
document and surface the results, given that DOM underlining is impossible?

### Options considered

| Option                                         | How it would work                                                                                         | Verdict    | Reason                                                                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. DOM squiggles via CSS / Range overlay       | Decorate text nodes like the generic content script does.                                                 | Rejected   | There are no text nodes for the document body. Measured ranges do not exist, so this cannot work at all.                                                            |
| 2. Paint squiggles on a canvas overlay         | Mirror Docs' layout (fonts, wraps, zoom, pages, columns, RTL, scroll) and draw underlines over its tiles. | Rejected   | Re-implementing a moving target's layout is extremely brittle and high-maintenance; any drift puts underlines over the wrong words. Not acceptable for a prototype. |
| 3. Read the document via Docs' export endpoint | Same-origin `fetch` of the plain-text export, then check the whole text.                                  | Rejected   | It is a network call, which SPEC §2.1 forbids outright, even though it is same-origin. It also lags typing by autosave and can be disabled by the document owner.   |
| 4. Chrome accessibility / debugger APIs        | Pull the document from the browser accessibility tree via privileged extension APIs.                      | Rejected   | Needs extra permissions/devtools access that the MV3 manifest (empty host permissions) does not grant; unavailable to a normal content script.                      |
| 5. Side-panel mode from page-exposed text      | Read Docs' accessible DOM copy or the user's selection, check locally, show results in a side panel.      | **Chosen** | Fully offline, uses only what the page already exposes, degrades gracefully, and keeps fixes inside Docs' own input path so undo still works.                       |

### Chosen approach: offline side-panel mode

Do not try to underline the canvas. Instead:

1. **Detect** only the top document frame (`docs.google.com/document/d/<id>`).
   Docs' hidden `about:blank` text-event iframe is explicitly ignored so keys
   are never handled twice (`detect.ts`).
2. **Read** text from the best offline source available (`text.ts`):
   - the _annotated canvas_ accessibility layer (`g[role=paragraph]` with text
     in run `aria-label`s), or the legacy HTML layout (`.kix-*` selectors), when
     Docs renders them;
   - otherwise the user's current selection, which Docs mirrors into its hidden
     input iframe for copy/paste.
   - No `fetch`, XHR, WebSocket, or any other network access. If neither source
     is available, the panel says it cannot read the document and asks the user
     to select some text.
3. **Check** with a _local, injected_ function (`adapter.ts`). The prototype does
   not import a checker, rules, a model, or messaging code; the lead supplies
   `check(text)` when wiring the engine. Checks are generation-guarded so a slow
   result cannot overwrite a newer one, and a DOM/selection change schedules a
   debounced re-read.
4. **Display** issues as side-panel rows (`logic.ts` → `GdocsIssueView`). Each
   row carries a bounded `before` / `original` / `after` snippet, severity,
   category and first replacement. This replaces the canvas squiggle with a
   readable list; there is no hover card or inline widget. The panel's AI area
   shows the literal text `AI not connected` (`AI_STATUS_LABEL`).
5. **Plan fixes without applying them** (`logic.ts`). `planSelection` /
   `buildFixPlan` pick the smallest unique window around an issue (or, if none
   exists, the occurrence index among Docs' "n of N" Find matches) and return the
   exact query and replacement text to paste. The lead's integration step drives
   Docs' Find box and input frame; pasting through that frame goes through Docs'
   own input handling, so Ctrl/Cmd+Z still works. `relocate` re-anchors a stored
   issue against newer text before a fix is attempted.

### Prototype surface

`apps/extension/gdocs/` (all read-only and offline):

- `detect.ts` — `isGoogleDocsUrl`, `isDocsChildFrameUrl`, `detectGdocsMode`.
- `text.ts` — `normalizeDocText`, `readDomText`, `textEventTarget`,
  `readSelectionText`.
- `logic.ts` — `findAllCI`, `queryWindows`, `planSelection`, `parseFindCount`,
  `relocate`, `truncateForCheck`, `buildIssueViews`, `buildFixPlan`.
- `adapter.ts` — `createGdocsAdapter({ doc, url, check, onSnapshot, maxChars? })`
  with `start()`, `stop()`, `refresh()`, `running`.
- `index.ts` — public exports; `selectors.ts` — every Docs selector and tuning
  value in one place; `README.md` — wiring snippet.
- Unit tests for each module, including happy-dom DOM fixtures and a source-scan
  test that asserts no network APIs are present.

### Limits and non-goals

- **No inline underlines, squiggles, or hover cards in Docs.** The canvas makes
  them infeasible without re-implementing Docs' layout; the side panel is the
  interface.
- **Text availability depends on Docs.** The accessibility copy may be absent on
  a normal setup and is rendered lazily on long documents; the selection fallback
  only covers text the user selects. Both are read-only observations; the panel
  surfaces which source was used via `GdocsSnapshot.source`.
- **Applying a fix is a seam, not shipped here.** These helpers produce a safe
  plan; actually opening Find, stepping to a match, and pasting is left to the
  lead's integration task. If a future Docs build blocks synthetic Find/paste,
  the integration should fall back to "copy the corrected text, paste it
  yourself" rather than typing blindly.
- **Selectors are volatile.** Docs is a closed app that changes without notice;
  when the real site breaks, update `selectors.ts`. The prototype was validated
  against happy-dom fixtures, not a signed-in live Docs session.
- **Very long documents** are capped at 60,000 characters (`DOCS_LIMITS`);
  `GdocsSnapshot.truncated` tells the panel when that happened.
- **No network, no export, no AI.** The only AI-facing output is the literal
  `AI not connected` label; everything else is deterministic local TypeScript.

### Verification

`pnpm check` (typecheck, ESLint, Vitest) must pass. Tests cover URL gating,
annotated/legacy DOM extraction, the selection mirror, context-snippet mapping,
fix planning (unique window, duplicate fallback, refusal on empty spans),
re-anchoring, truncation, debounced re-checks, stale-result discarding, and an
automated source scan proving there is no network API usage.

## Google Docs integration — Wave 3 (task Y3)

The task-11 prototype is now mounted and usable from the extension. This section
records what changed and the boundary of what works.

### What now ships

- `apps/extension/content/gdocsPanel.ts` exports one self-contained entry,
  `mountGdocsIntegration()`, so the content entry needs a single wiring line
  (the entry file is owned by another agent and was **not** edited here). The
  exact line to add to `apps/extension/content/entry.ts` is:

  ```ts
  import { mountGdocsIntegration } from './gdocsPanel';
  mountGdocsIntegration();
  ```

  It is a no-op off `docs.google.com/document/d/<id>`, and `start()`/`stop()`
  control observation. It never imports the content controller and draws no
  inline squiggles on the canvas.

- The existing `createGdocsAdapter` reads the canvas accessibility copy (or the
  selection mirror), runs an injected local checker, and maps issues to
  `GdocsIssueView` rows. When no checker is injected the mount uses the existing
  local `CHECK_REQUEST` message over `chrome.runtime` (never a network call).
- A fixed-position side panel lists each issue as `before` / `original` /
  `after` text with its title, message and a Fix button, plus the literal
  `AI not connected` (`AI_STATUS_LABEL`). Identical snapshots are not
  re-rendered so the panel cannot feed the adapter's own mutation observer.
- Fix application (`apps/extension/gdocs/apply.ts`, exported from the gdocs
  index) now has a real two-step path: (1) build the existing `FixPlan` and try a
  best-effort synthetic insert through Docs' hidden input sink; (2) when that is
  blocked, call the local `navigator.clipboard.writeText` (no network) and show
  a `copy and paste yourself` hint. A missing clipboard API is guarded and
  still shows the manual hint instead of throwing. The input driver and
  clipboard are injectable for deterministic tests.
- Tests use a Docs-like happy-dom canvas fixture and cover read → issue plan →
  panel render, the copy fallback, the no-clipboard guard, the synthetic-success
  case, non-Docs gating, panel teardown, and an automated source scan for
  network / AI-model code. The pre-existing gdocs no-network test also scans
  the new `apply.ts`.

### What still cannot work (by design)

- **Inline squiggles / hover cards on the canvas** remain infeasible (option 2
  in the table above). The side panel is the only surface; no DOM range in the
  document body is decorated.
- **Reliable synthetic apply.** Current Docs ignores injected keystrokes into
  its input sink, so the default driver reports "blocked" and the clipboard
  fallback is the normal outcome. The in-Docs insert is best-effort and is not
  guaranteed to be undo-safe on every Docs build; the manual paste is the
  safety net.
- **Whole-document capture when the accessibility DOM is absent.** Only what
  Docs exposes in the annotated/legacy DOM (often just visible pages) or the
  user's current selection can be checked. There is no export endpoint (that
  would be a forbidden network call), so unfetched or unseen text is not checked.
- **Long documents** are still capped (`DOCS_LIMITS.maxCheckChars`) and the
  panel surfaces `truncated` when that happens.
- **Selector volatility.** Docs is a closed app; when a selector changes,
  `apps/extension/gdocs/selectors.ts` is the single place to update. These
  fixtures are happy-dom simulations, not a signed-in live Docs session.
- **AI features** are unchanged: the only AI-facing output is the literal
  `AI not connected` label. No model, LLM SDK, or API call exists anywhere in
  this integration.
