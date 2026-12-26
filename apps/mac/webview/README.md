# Mac webview host

The hidden Tauri window loads this small, fully offline webview. It hosts both
panels in one document:

- `apps/mac/ui/src` — the results panel (issues + readability + AI placeholder);
- `apps/mac/insights/src` — the insights panel (scores, tone, analytics, AI placeholder).

Both are pure Preact views. This folder is only their host:

- `engine.ts` is the **single local checking engine**. It assembles the merged,
  offline `@quill/core` modules — `engine` (`checkText`), `analytics`
  (`textStats`, `goalProgress`, `exportWordLog`), `scoring` (`scoreWriting`),
  `tone` (`detectTone`), `goals` (`applyGoals`, `goalAdherence`) and `insights`
  (`buildInsights`, given the canonical `goalAdherence` override) — to produce
  both the issue list and a finite `InsightsPayload`. No text is sent to Rust.
- `store.ts` holds the single `{ result, insights }` snapshot both panels render
  from. It is a framework-free observable store, unit-tested without a DOM.
- `ipc.ts` is a thin wrapper around Tauri's in-process IPC. `check_selection` asks
  the local Swift accessibility helper for the current system selection, and
  `replace_selection` writes a fix back, naming the text the selection must still
  hold so that nothing else is overwritten. Checking never crosses IPC. There is no `fetch`,
  `XMLHttpRequest`, WebSocket, remote script/font or any other network code.
- `app.ts` mounts both panels, re-renders them from the store, checks editor
  input locally, and forwards Apply/Ignore/Add-to-dictionary actions to the
  shell-supplied handlers. `checkSelection()` reads the system selection over
  IPC and then checks its text locally.
- `entry.ts` is the browser entry that finds the host elements and starts the
  app with the real Tauri bridge.
- `index.html` / `webview.css` are local-only assets (no remote URLs).

## Build

```sh
node apps/mac/webview/build.mjs
```

esbuild (a root devDependency) bundles `entry.ts`, both panels and the real
core modules into a single self-contained `dist/webview.js`, inlines the
Hunspell dictionaries as strings, and copies the local HTML/CSS alongside it.
`src-tauri/tauri.conf.json` points `build.distDir` at this `dist` folder while
keeping the window hidden and the menu-bar tray.

## Where a fix goes

Text read with the shortcut is written back to the app it came from. Text typed
in Quill's box, or edited there after the shortcut, is fixed in the box only.
Added words are kept in `localStorage`; ignored suggestions last until Quill quits.

## Runtime flow

1. Rust exposes only `check_selection()`, which reads the system selection via
   the local Swift helper. It contains no rule, check, score or insight code.
2. The webview checks text locally in TypeScript (`engine.ts`) — triggered by
   editor input or a selection read. The rules, readability, scores, tone,
   goals and analytics all come from the offline `@quill/core` modules.
3. The resulting payload is written to the local store and both panels update.

"AI not connected" is rendered literally by both panels at all times; there is
no AI seam or model in this folder.
