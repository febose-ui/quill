EXTENSION DONE

# STATUS — EXTENSION

Last update: 2026-11-17 (LANE 5 integration verification appended below; the
2026-11-13 extension-lane detail is preserved for history)

## Integration verification — 2026-11-17 (LANE 5)

Verified in the merged tree `wt/integration-mac` (`quill-v2` @ `4600fca`, already
containing `git merge engine`). All commands were serialized through
`.wt/heavy.sh`:

- `pnpm check`: **PASS** — typecheck clean, ESLint clean, **770 tests / 68 files**
  (up from 247 when this file was first written; includes the merged engine and
  UI lanes).
- `pnpm format:check`: **PASS**.
- `pnpm --filter @quill/extension build`: **PASS** — `apps/extension/dist` loads
  `content/entry.js` + `background/index.js`, `host_permissions: []`, no network
  tokens in shipped JS.
- Privacy/compliance guardrail (`packages/core/audit/compliance.test.ts`):
  **PASS** (6 tests).
- Headless e2e smoke: **PASS** — the built MV3 extension loaded in headless
  Brave over CDP and painted 4 underlines for known mistakes; the webview bundle
  rendered both panels with "AI not connected" and no JS errors. No Playwright/
  Puppeteer is installed, so CDP via Node built-ins was used. Reproducible with
  `./verify-headless.sh`.

Full matrix, build output, and risks: `docs/extension/INTEGRATION.md`.
Note: the paths below reflect the extension lane's original `packages/extension`
layout; the authoritative layout in this tree is `apps/extension`.

Load it: `brave://extensions` → Developer mode → Load unpacked → `/Users/ops/quill/packages/extension/dist`
(details in `docs/extension/INSTALL.md`).

## Verification (final run)

| Check | Command (in `packages/extension`) | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p tsconfig.json` | 0 errors |
| Unit tests (Vitest) | `npx vitest run` | **247 passed** (15 files) |
| E2E, mock engine | `npx playwright test` | **214 passed, 0 failed**, 10 skipped (2 workers) |
| E2E, **real engine** (merged `engine` branch, LaunchAgent on :8730) | `QUILL_ENGINE=real npx playwright test --workers=2` | **170 passed, 0 failed**, 54 skipped |
| Build | `npm run build` → `packages/extension/dist` | built |

Skipped tests are deliberate. With the mock: the 4 opt-in perf measurements (`QUILL_PERF=1`) plus 6 tests that need
the real engine. With the real engine: tests that assert the mock's exact, deterministic output (they `test.skip`
with that reason). The real engine runs every test that doesn't depend on exact model output, including request-shape
checks (captured from the service worker's network traffic).

Latency: `docs/extension/PERF.md`. Typo → underline 379 ms. Keystroke → paint in a 2,000-word field 13–14 ms
(browser baseline 5–6 ms); 200 fast keystrokes mid-document: 0 long tasks, no dropped frames. Rewrite click → first words 2.7 s (model-bound; extension overhead ≈ 10 ms).

## Checklist

### Done
- [x] **Content script on every editable field**: textarea, text inputs, contenteditable, including editors inside
  shadow DOM and same-origin iframes. Editor compatibility is tested against real React, ProseMirror (Notion/ChatGPT
  style), Lexical, Slate (Slack style), Draft.js (X style), and Gmail-style compose markup.
- [x] **Underlines that track typing, scroll, resize, zoom and scroll containers** without touching the site's DOM or
  caret. They are drawn in a per-frame shadow root, all DOM work happens once per animation frame, and suggestions
  shift locally while checks are in flight.
- [x] **Checking cadence**: `/check/fast` 250 ms after typing stops, `/check` after a 1.5 s pause, stale answers
  rebased onto the current text, offline retry with backoff.
- [x] **Hover card**: Accept (also any alternative chip), Dismiss, Add to dictionary, Learn more (`/explain`), Open
  Quill. Fixes are applied with real editing events (beforeinput → execCommand → paste → direct), verified, and
  native undo works (tested on all editors).
- [x] **Floating badge** per field with count and worst-category colour. Click opens the side panel.
- [x] **Side panel** (`chrome.sidePanel`): suggestions grouped by category with filters, score dial, tone, goals
  editor, Fix all correctness, words/reading time/readability, weekly stats (`/stats/weekly`), keyboard navigation
  (↑↓ / Enter / A / D), offline state with start instructions, light/dark.
- [x] **Rewrite with AI**: selection button + Alt+Shift+R; improve/shorten/expand/formal/casual/confident/friendly/
  simplify/custom; streaming preview (SSE relayed by the service worker), Stop, Replace / Insert below / Copy / Retry;
  quality picker fast/best/think (remembered).
- [x] **Generate reply** (`/reply`): "Draft a reply" in Gmail replies (thread as context, quoted history excluded),
  "Write with AI" in Gmail compose (subject as context) and in empty reply boxes elsewhere (X post, forum thread, or
  nearby page text). Quick-reply chips, editable context, Insert / Copy.
- [x] **Google Docs sidebar mode**: reads the text (accessibility layer → document export → selection), checks it,
  applies fixes via Docs' Find + paste with verification and a copy-to-clipboard fallback. Documented in
  `docs/extension/GOOGLE_DOCS.md`.
- [x] **Popup**: engine status from `/health` with a clear "Quill engine isn't running" state and the exact start
  command (copy button, Retry), on/off globally and for this site, quick goals, open sidebar.
- [x] **Options page**: theme (system/light/dark), language, default AI quality, badge/rewrite toggles, writing goals,
  personal dictionary (add/remove/search/import/export .txt), per-site list, keyboard shortcuts, engine address with a
  connection test and start instructions.
- [x] **Keyboard shortcuts**: Alt+Shift+Q opens the sidebar, Alt+Shift+P opens the popup, Alt+Shift+R rewrites the
  selection.
- [x] **Light/dark** follows the system everywhere, including in-page UI; it can be overridden in options.
- [x] **Own icon set** (feather quill on green, `src/icons`) and original wording throughout. No Grammarly name, logo
  or text.
- [x] **Mock engine** following `docs/CONTRACT.md` (`test/mock-engine`), used by the unit and e2e suites.
- [x] **Smooth with 2,000 words**: the e2e suite asserts no long tasks while typing in a 2,000-word textarea and
  contenteditable, with 300 underlines each, and measures frame gaps and keystroke → underline (`typing-smooth.spec.ts`).
- [x] **Editor compatibility suite** (`editors.spec.ts`): for each of the 9 editor fixtures, reading, selection mapping,
  underline rects and fixes (mid-word, line edges, multi-word, deletion, multi-line, five in a row) with one undo
  restoring both DOM and editor model. Empty lines (Gmail `<div><br></div>`), Slate deletions, Draft/Lexical
  multi-line fixes and emoji splitting were fixed along the way.
- [x] **Google Docs hidden iframe** is ignored (no checking of Docs' hidden input box; it can't answer for the page).
- [x] Engine merged (`git merge engine`, clean), suites run against the real engine, PERF.md, INSTALL.md.

### Not done / limitations (honest)
- **Live sites weren't driven in this environment** (no logged-in sessions for Gmail, Notion, X, Slack, ChatGPT,
  LinkedIn, Reddit, Discord, Google Docs). Every one of them is covered by local fixtures with the same editor
  frameworks and markup patterns, served at the real hostnames where it matters (mail.google.com, x.com,
  docs.google.com). Real-site quirks may still show up.
- **Google Docs**: selectors and Find/paste automation are verified only against the fake Docs fixture. Docs'
  accessibility layer is normally not available to non-allow-listed extensions, so on real Docs Quill will usually
  read the text through the document export (a few seconds behind typing) or your selection. No inline underlines
  and no rewrite toolbar in Docs (by design; see GOOGLE_DOCS.md).
- Engine-side observations, not extension bugs (see `docs/extension/REQUESTS.md`): `/rewrite` sends its text almost
  all at once (first token ≈ 1.8 s, done ≈ 2.0 s), and `/check` is around or over its 4 s target.

## Needs owner
- **Try it once on real Google Docs** (5-minute checklist at the end of `docs/extension/GOOGLE_DOCS.md`). If Find or
  paste automation is blocked there, fixes fall back to "copied, paste it yourself"; the selector file to adjust is
  `packages/extension/src/content/gdocs/selectors.ts`.
- Optionally, spot-check Gmail / Notion / X / Slack in your logged-in Brave (underline, Accept, Ctrl+Z).

## Notes for the next agent
- Source of truth: `packages/extension/**` on `main` in `/Users/ops/quill`. `dist/`, `dist-*/`, `test-results/` and
  `test/fixtures/.built/` are build outputs (ignored by git). Never edit them.
- Decisions with reasons: `docs/extension/DECISIONS.md`. Contract notes for the engine: `docs/extension/REQUESTS.md`.

## 2026-11-17 — final five-lane integration

- [x] Merged `engine` into `quill-v2` (`7962d11`), then all five lane branches.
- [x] UI: keyboard accept/dismiss, ignore-everywhere, undo toast, dark mode and
      reserved layout (`38b793b`); before/after PNGs in `docs/extension/screenshots/`.
- [x] Adapters: textarea mirror origin, scroll/resize/zoom re-measure, clipping,
      caret/selection, native undo, nested/long-document integrity, Gmail gating,
      Docs guarded insert (`eb28566`); 22/22 new e2e tests pass.
- [x] Contract: `UNDO_REPLACEMENT` and persisted `IGNORE_RULE` wired through
      cards, side panel, background and content (`84f97b5`).
- [x] Gate on the final merged tree: `pnpm check` (74 files / 820 tests),
      `format:check`, extension + webview builds, `cargo check`/`cargo test`
      (7 tests), compliance guardrail (6), and both headless smoke tests PASS.
- **Needs owner:** logged-in Gmail / Docs / Notion / Outlook spot checks and
  macOS Accessibility permission. The Mac app is built (webview + Rust release
  + Swift helper) but not installed or launched; back up any installed copy
  before replacing it.
