# Installing Quill

Quill is free, private, and open-source. It is local-only: rule-based checks,
dictionaries, the thesaurus and the optional AI engine all run on your own
Mac. There is no telemetry, and no network access to anyone else's servers —
the engine listens on `127.0.0.1`, and the only remote fetch the extension
ever makes is Google Docs' own text export for Docs support.

## Browser extension (Chrome / Brave)

Quill ships as a Manifest V3 extension. It talks only to the local Quill
engine on `127.0.0.1` (plus Google Docs' own text export for Docs support).

1. Build the extension. From the repository root:

   ```sh
   pnpm install --offline
   pnpm check
   pnpm --filter @quill/extension build
   ```

2. Open `chrome://extensions` (or `brave://extensions`) and enable
   **Developer mode**.

3. Choose **Load unpacked** and select the `packages/extension/dist`
   directory (the extension build script writes there; older installs may
   still point at `apps/extension/dist` — rebuild and reload the new path).

4. Pin Quill from the extensions menu, open any text area or contenteditable
   field, and start typing. Underlines and suggestion cards appear locally.
   Double-click any word for instant synonyms.

5. Open the popup to choose a locale (`en-GB` or `en-US`), toggle individual
   check categories, and manage your personal dictionary. The side panel
   (Alt+Shift+Q) adds tone, goals, per-category performance, the AI writing
   check, originality scans, citations and weekly stats.

## macOS menu-bar app

The desktop app is a Tauri shell with a Swift accessibility helper. It uses the
global shortcut **Cmd+Shift+.** to check the current selection.

1. Install the Rust toolchain and Xcode command-line tools.

2. From the repository root, install dependencies and build the local webview
   bundle (the Swift helper needs only the Xcode command-line tools):

   ```sh
   pnpm install --offline
   node apps/mac/webview/build.mjs
   cd apps/mac/shell/src-tauri
   cargo check --offline
   cargo build --release
   ```

3. Run the Tauri app from `apps/mac/shell` (`cargo tauri dev` for development, or
   bundle a `.app` with `cargo tauri build`). It is a menu-bar app with no main
   window.

4. Grant **Accessibility** permission to Quill in
   System Settings → Privacy & Security → Accessibility so the helper can read
   and replace the selected text.

5. Select text in any app and press **Cmd+Shift+.** to open the results panel.

## Privacy and offline notes

Quill is local-only by design:

- No telemetry, analytics, or crash reporting.
- No network calls of any kind — no remote fonts, scripts, or services.
- No AI models or API calls. The single provider seam is inert until a future
  release, and today reports "AI not connected".

See [Privacy](PRIVACY.md) for the full statement, and [README](README.md) for an
overview.
