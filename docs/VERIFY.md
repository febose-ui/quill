# Manual verification checklist

Everything automated is green (`pnpm check`: **770 tests / 68 files**;
`pnpm format:check`; the compliance guardrail; `cargo check --offline`,
`cargo test --offline`, the release build, and both offline builds). The four
steps below are the only ones that need your machine, accounts and macOS
permissions. They are not code gaps — the flows they exercise are covered by
happy-dom end-to-end tests and by a real headless-browser smoke test.

A reproducible headless smoke test is included: after building the extension and
webview, run `./verify-headless.sh` from the repo root. It loads the built MV3
bundle in headless Brave over the DevTools Protocol and checks that underlines
appear, then checks that the webview panel renders; it needs only Brave and Node
(no Playwright/Puppeteer). It connects solely to loopback ports. Results and
limitations are in `docs/extension/INTEGRATION.md`.

## 1. Build and load the Chrome extension (offline)

```bash
cd /Users/ops/quill
pnpm install --offline
pnpm --filter @quill/extension build
```

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select `apps/extension/dist`.

The manifest uses `content/entry.js` and `background/index.js` from the build;
the dictionaries are inlined, so no network is needed.

## 2. Textarea and Gmail

1. Open any page with a `<textarea>` or `contenteditable`, or a Gmail compose
   window.
2. Type text containing a known issue, e.g.:
   `This is is a very long sentence with repeated repeated words and recieve spelling mistakes.`
3. Expect: coloured underlines, a suggestion card with `n of N` navigation, and
   the live side panel updating scores, tone, goals and analytics as you type.
4. Click **Accept** to apply a fix, **Ignore** to suppress it, or **Add to
   dictionary** to persist a word. In Gmail compose, the observer registers the
   editor automatically.

## 3. Google Docs

1. Open a Google Doc. Quill mounts a side panel for Docs (canvas text cannot
   carry inline squiggles).
2. Expect a list of `before / original / after` suggestions and the literal
   "AI not connected" label.
3. Applying a fix attempts the in-Docs edit; if Docs blocks synthetic input,
   Quill copies the replacement to your clipboard and shows a "copy and paste
   yourself" hint.

## 4. macOS menu-bar app

```bash
cd /Users/ops/quill
node apps/mac/webview/build.mjs
cd apps/mac/shell/src-tauri
cargo check --offline
cargo build --release
```

1. Grant Accessibility permission to the built app in
   **System Settings → Privacy & Security → Accessibility**. Without it the
   helper returns `accessibility_not_authorized`.
2. Launch the app. It lives in the menu bar (no main window).
3. Select text in any app and press **Cmd+Shift+.**. The Swift helper reads the
   selection; the Tauri webview runs the **TypeScript** engine and shows the
   results and insights panels. Rust contains no checking logic.
4. Apply or ignore a suggestion from the panel.

## 5. Plug in your AI model later

The only seam is `packages/core/ai/Provider.ts`. Implement `Provider`
(`rewrite(text, style)` and `tone(text)`), add a `createProvider` factory that
returns `NullProvider` until configured, and inject it into
`apps/extension/rewrite` (mount that card in the side panel), the cards' rewrite
area, the popup, the Mac panels and the Docs panel. Keep it local: a remote API
would break the no-network contract.

See [FINAL_REPORT.md](FINAL_REPORT.md) for the full feature list and
[DECISIONS.md](DECISIONS.md) for the Google Docs reasoning.
