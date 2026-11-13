# Extension decisions

Each entry: what was decided and why. Newest at the bottom.

1. **npm, not pnpm, inside `packages/extension`.** The root `pnpm-workspace.yaml` is frozen and a pnpm install would write a
   root lockfile/`node_modules` outside my folders. `npm install` in the package keeps every byte inside `packages/extension`.
   `pnpm -r build` from the root still works because the package has a normal `build` script.
2. **Pinned toolchain to known-stable majors:** TypeScript 5.9, Vite 7, Vitest 3, Preact 10, Playwright 1.64.
   Playwright 1.64 uses Chromium revision 1248, which is already in the local Playwright cache, so tests need no download.
3. **Preact + TypeScript, custom Vite build script** (`scripts/build.mjs`) rather than a CRX plugin: pages are ES modules,
   `content.js` is a single IIFE (MV3 content scripts can't be modules), `background.js` is one ES module.
4. **All engine traffic goes through the service worker.** Content-script fetches are subject to the page's CORS and
   Private Network Access rules; the worker has `host_permissions` for `http://127.0.0.1/*` (any port) and `localhost`.
   Streaming (`/rewrite`, `/reply`) is relayed over a `chrome.runtime` Port; disconnecting the port aborts the fetch.
5. **Engine URL is a setting** (default `http://127.0.0.1:8730` from the contract) so tests can point at a mock on a random port.
6. **One shadow-DOM host per frame** (`<quill-root>`, open mode so Playwright can inspect it) at document (0,0) holding all
   in-page UI. Nothing is ever inserted inside the site's editor DOM.
7. **Textarea/input geometry via an invisible mirror div** with copied typography; contenteditable geometry via `Range`
   rects per text node (never element boxes).
8. **Applying a fix uses real editing events**, verified against the full expected text after every step.
   Contenteditable, in order: synthetic `beforeinput` (`insertReplacementText` with a DataTransfer, or
   `deleteContentBackward` for a deletion) that model-owning editors (Slate/Lexical) handle → if the editor cancels
   it without changing anything, offer it a paste and otherwise give up, never editing the DOM behind a model-owning
   editor → multi-line text: synthetic paste → `document.execCommand("insertText")` (native undo;
   ProseMirror/Draft/Gmail read the DOM mutation) → single-line paste → direct Range edit as a last resort.
   Textarea/input: `execCommand("insertText")` (native undo) → prototype value setter + `input` event (React's value
   tracker sees the change). Adapters record the step that worked in `lastStrategy` (shown in the editors e2e
   annotations).
9. **Side panel ↔ page goes through the service worker as a hub.** Each frame publishes a `DocState` for its active field;
   the worker keeps the latest per tab and forwards panel commands to the frame that owns it. If the worker restarted it
   asks frames to republish.
10. **Google Docs pages run a separate "sidebar mode" module** instead of inline underlines (Docs draws on a canvas).
11. **Fake sites in e2e tests use Playwright request routing**: `https://mail.google.com/...`, `https://docs.google.com/document/...`
    etc. are fulfilled from local fixture files, so the content script sees the real hostnames.
12. **Underline DOM nodes are keyed by suggestion id, measurements by id+position.** Positions shift on every keystroke
    before the caret; keying nodes by position rebuilt hundreds of nodes per keystroke in long documents (241 ms
    keystroke→paint). Ids survive shifts, so only styles change (13 ms). See PERF.md.
13. **The service worker unwraps the content script's `{ok, data|error}` reply** before posting `commandResult` to the
    panel, so a refusal in the page is `ok: false` on the port (it was `ok: true` wrapping an error).
14. **Reply context for forum/social posts is the thread** (up to 4 preceding posts, oldest first, trimmed from the
    oldest end to 4,000 chars), not just the last post: an answer without the question it answers is poor context.
15. **Rewrite button suppression after Esc is keyed by position + selected text**, and cleared by any new pointer
    selection or Shift/Ctrl+A keyboard selection: re-selecting deliberately must offer the button again.
16. **The panel opens outside the field** when the selection is within 24 px of the field's top/bottom edge, instead
    of overlapping the field's border by a few pixels.
17. **Real-engine e2e runs read request bodies from the service worker's network events** (Playwright sees extension
    service-worker fetches), so request-shape assertions run against both engines; only exact-output assertions are
    mock-only.
18. **No rewrite UI in Google Docs.** The selection lives on Docs' canvas and Docs mode is sidebar-only by design
    (see GOOGLE_DOCS.md); the side panel has no rewrite section. Rewrite/reply cover every DOM editor.
19. **Side-panel commands carry a `requestId` that the hub echoes in `commandResult`.** Results are matched by id, so
    two commands that finish out of order (a slow apply and a quick dismiss) can't be credited to each other. A result
    without an id falls back to the oldest pending command, and a dropped port fails every pending command.
20. **Nothing runs in frames nested inside a Google Docs document**, and child frames don't answer panel commands they
    can't handle. Docs' hidden text-event iframe is `about:blank`, so without this the inline checker attached to
    Docs' hidden input box (sending keystrokes to the engine) and its "No active text field" reply won any
    `tabs.sendMessage` broadcast over the top frame's real answer.
