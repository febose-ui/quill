# Mac webview host (Y5)

The hidden Tauri window loads this small, fully offline webview. It hosts both
panels in one document:

- `apps/mac/ui/src` — the results panel (issues + readability + AI placeholder);
- `apps/mac/insights/src` — the insights panel (scores, tone, analytics, AI placeholder).

Both are pure Preact views. This folder is only their host:

- `store.ts` holds the single `{ result, insights }` snapshot both panels render
  from. It is a framework-free observable store, unit-tested without a DOM.
- `ipc.ts` is the only channel to the shell — Tauri's in-process IPC. There is
  **no** `fetch`, `XMLHttpRequest`, WebSocket, remote script/font or any other
  network code. It can be driven by an injected `Invoke` in tests.
- `app.ts` mounts both panels, re-renders them from the store, checks editor
  input over IPC, and forwards Apply/Ignore/Add-to-dictionary actions to the
  shell-supplied handlers.
- `entry.ts` is the browser entry that finds the host elements and starts the
  app with the real Tauri bridge.
- `index.html` / `webview.css` are local-only assets (no remote URLs).

## Build

```sh
node apps/mac/webview/build.mjs
```

esbuild (a root devDependency) bundles `entry.ts` plus both panels into a single
self-contained `dist/webview.js` and copies the local HTML/CSS alongside it.
`src-tauri/tauri.conf.json` points `build.distDir` at this `dist` folder while
keeping the window hidden and the menu-bar tray.

## Runtime flow

1. The Rust shell exposes `check_text(text)` as a Tauri command. It runs a
   deterministic, local rule engine and returns a serializable
   `{ result, insights }` payload. No HTTP/network crate is involved.
2. The webview calls that command over Tauri IPC (`checkText` in `ipc.ts`).
3. The returned payload is written to the local store, and both panels update.

"AI not connected" is rendered literally by both panels at all times; there is
no AI seam or model in this folder.
