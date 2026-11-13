# Common brief for every agent working on the Quill extension

Quill = a personal Grammarly-style writing assistant: a Chrome/Brave MV3 extension (this package) + a local HTTP engine
(built by a different team in packages/engine, NOT yours). The ONLY link to the engine is docs/CONTRACT.md (frozen) — read it.

Repo: /Users/ops/quill, package: /Users/ops/quill/packages/extension (TypeScript, Vite, Preact 10, Vitest 3, Playwright 1.64).

## Hard rules
- Write ONLY the files/dirs assigned to you in your task. Reading anything is fine. Never touch packages/engine,
  repo-root files, docs/CONTRACT.md, OWNERSHIP.md, or files owned by another agent. Other agents are editing their own
  areas of this package in parallel right now.
- Shared files you may make small ADDITIVE edits to (new optional fields/types/helpers only, never rename/remove):
  src/shared/messages.ts, src/shared/settings.ts, src/shared/categories.ts, src/shared/pages.css. Mention every such edit
  in your final report. Everything else outside your area (background/, content/index.ts, content/context.ts,
  content/ui/root.ts, adapters/ unless assigned, harness): do NOT edit — describe the needed change in your final report.
- No git commands that change anything (no commit/stash/reset/checkout/clean). The parent agent commits.
- Do not npm install anything. Preinstalled: preact, vite, @preact/preset-vite, vitest, happy-dom, @playwright/test,
  typescript, @types/chrome, react/react-dom 18, prosemirror-*, lexical/@lexical/*, slate/slate-react/slate-history, draft-js.
- Never build into `dist/` (other agents share it). Build into your own folder:
    cd /Users/ops/quill/packages/extension && QUILL_OUT=dist-<you> node scripts/build.mjs
  and run your e2e specs against it:
    QUILL_EXT_DIR=dist-<you> npx playwright test <your spec files>
  Unit tests: `npx vitest run test/unit/<your files>`. Typecheck: `npx tsc --noEmit -p tsconfig.json` (errors in other
  agents' in-progress files may appear; fix only yours, but yours must be clean).
- No stubs, no TODOs, no fake data in product code, nothing "left for later". Real implementation, tested, green.
- Own name/wording/icon only — never Grammarly's name, logo, or text in the UI.

## What already exists (read these first)
- src/shared/contract.ts — contract types. src/shared/messages.ts — internal protocol (EngineCall, StreamStart,
  DocState, PanelCommand, ports). src/shared/client.ts — `engine({kind,...})` one-shot calls and `stream(start, onMsg)`
  for /rewrite and /reply (works from content scripts AND extension pages; everything goes via the service worker).
- src/shared/settings.ts — Settings in chrome.storage.local "settings" (getSettings/updateSettings/onSettingsChanged/
  addToDictionary/isSiteEnabled/hostOf). src/shared/categories.ts — CATEGORY_META colours/labels, worstCategory, scoreColor.
- src/shared/theme.css — design tokens (--q-*) for light/dark (follows system; data-theme="light|dark" overrides).
  src/shared/theme.ts — followTheme()/applyTheme(). src/shared/pages.css — buttons, chips, inputs, switches for pages.
  Visual language: clean, rounded, Quill green accent (--q-accent), category colours red/blue/green/purple
  (correctness/clarity/engagement/delivery), soft shadows, 150–250ms eased animations, no layout jank.
- src/background/ — service worker: engine relay, SSE relay, side-panel hub (DocState per tab; panel commands forwarded
  to the owning frame), `open-sidebar` command (Alt+Shift+Q), toolbar badge.
- src/content/index.ts — content entry: builds ContentContext (src/content/context.ts) and starts modules:
  inline/ (startInline), rewrite/ (startRewrite), gdocs/ (startGoogleDocs, only on docs.google.com/document/*).
  Routes PanelCommands to modules' handleCommand. src/content/ui/root.ts — the per-frame shadow-DOM root
  (ctx.ui.decorations / ctx.ui.floating / ctx.ui.measure layers, ctx.ui.addStyle(key, css)). Import CSS as strings with
  `import css from "./x.css?inline"` and add via ctx.ui.addStyle.
- src/content/adapters/ — FieldAdapter (types.ts): read(), text, getSelection(), select(), rangeRects() (viewport
  rects), replaceRange() (applies text with real editing events; undo works). fields.ts: editableRoot(), createAdapter().
  diff.ts: diffText/shiftSuggestions. textModel.ts: contenteditable flattening.
- test/mock-engine/ — contract-exact mock engine (rules.mjs has the deterministic rules: misspellings like
  teh/recieve/definately/wierd/occured/alot/thier/freind..., lowercase "i", repeated word, "a apple", double space,
  sentence capital, wordy phrases "in order to"/"due to the fact that", bland "very good"/"nice"/"a lot of",
  hedges "I think"/"maybe"/"just wanted to", long sentence ≥35 words as an "ai" suggestion in /check; /rewrite and
  /reply stream deterministic text word by word; text containing "__mock_error__" makes /rewrite stream an error).
  Test helpers (not contract): GET /__mock/requests, POST /__mock/config {checkDelayMs, streamDelayMs, ai, failNext}.
- test/e2e/harness.ts — Playwright fixtures: `page`, `context`, `ext` (id, sw, url(), setSettings(), getSettings(),
  tabIdOf(page)), `fixture(path)` → URL on a local static server for test/fixtures, `fakeSite(urlGlob, fixtureFile)`
  serves a fixture at a real hostname (e.g. https://mail.google.com/**), `engine` (url, mock handle). Quill's in-page UI
  is inside `quill-root` (open shadow root; Playwright CSS locators pierce it). The side panel can be tested by opening
  ext.url(`sidepanel.html?tabId=${await ext.tabIdOf(page)}`) in a second page. Real engine mode: QUILL_ENGINE=real
  (then `engine.mock` is null and outputs are non-deterministic: write assertions that hold for any sane engine where
  you can, e.g. "a correctness suggestion appears for 'teh'", and guard mock-only assertions with `test.skip(engine.real)`).

## Final report (your last message)
Files created/changed; what works; test commands run with exact pass counts; anything you could not do and why;
requested changes to files you don't own (exact diff or description).
