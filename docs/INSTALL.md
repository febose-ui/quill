# Installing Quill

Quill has two browser-extension lanes:

- **Engine-backed** — `packages/extension` plus the local HTTP engine in
  `packages/engine`. This lane provides LanguageTool-backed checks, statistics,
  rewrites, and optional AI features through a local model proxy.
- **Offline-only** — `apps/extension` plus `packages/core`. This lane uses only
  bundled deterministic rules and dictionaries, with no engine and no runtime
  network access.

For a fresh development machine, start with the step-by-step
[dev-box setup](DEVBOX.md). The sections below are the platform-specific
installation notes. The offline-only lane is the free, private, open-source,
local-only, no telemetry, no network, rule-based implementation; the
engine-backed lane adds local LanguageTool and optional proxy-backed AI
features.

## Common requirements

- Node.js 22 or newer and npm
- pnpm 10 (`corepack enable` on most Node installations)
- Java 17 or newer, `curl`, `unzip`, and `sha256sum`/`shasum` for the
  engine-backed lane
- Chrome or Brave for the browser extensions
- Rust and the Xcode command-line tools for the macOS menu-bar app

Use `pnpm install` on a fresh clone. The older `--offline` install command only
works after the machine's pnpm store has already been populated.

## Engine-backed browser extension

1. Install workspace dependencies, download LanguageTool, build, and start the
   engine:

   ```sh
   cd ~/quill
   pnpm install
   pnpm --filter engine run setup
   pnpm --filter engine build
   pnpm --filter engine start
   ```

   Keep the engine terminal open. `curl http://127.0.0.1:8730/health` should
   return JSON with `ok:true` and `rules:true`. Without a model proxy,
   `ai:false` is expected.

2. In another terminal, build the extension:

   ```sh
   cd ~/quill/packages/extension
   npm ci
   npm run build
   ```

   `packages/extension` intentionally uses npm and its own lockfile.

3. Open `chrome://extensions` (or `brave://extensions`) and enable
   **Developer mode**.

4. Choose **Load unpacked** and select `~/quill/packages/extension/dist`.

5. Pin Quill from the extensions menu, open a supported text field, and start
   typing. The popup and options page include copyable engine-start commands
   that assume the documented `~/quill` clone location.

The engine listens only on `127.0.0.1`. If it runs on a remote dev box, use an
SSH forward such as `ssh -N -L 8730:127.0.0.1:8730 user@devbox` and make sure
the browser loading the extension can reach that local port.

## Offline-only browser extension

1. From the repository root:

   ```sh
   cd ~/quill
   pnpm install
   pnpm check
   pnpm --filter @quill/extension build
   ```

2. Open `chrome://extensions` (or `brave://extensions`) and enable
   **Developer mode**.

3. Choose **Load unpacked** and select `~/quill/apps/extension/dist`.

This lane performs local deterministic checks only. It does not connect to the
engine, LanguageTool, or a model proxy.

## macOS menu-bar app

The desktop app is a Tauri shell with a Swift accessibility helper. It uses the
global shortcut **Cmd+Shift+.** to check the current selection and requires
macOS.

1. Install the Rust toolchain and Xcode command-line tools.

2. From the repository root, install dependencies and build the local webview
   bundle:

   ```sh
   cd ~/quill
   pnpm install
   node apps/mac/webview/build.mjs
   cd apps/mac/shell/src-tauri
   cargo check
   cargo build --release
   ```

3. Run the Tauri app from `apps/mac/shell` (`cargo tauri dev` for development,
   or bundle a `.app` with `cargo tauri build`). It is a menu-bar app with no
   main window.

4. Grant **Accessibility** permission to Quill in System Settings → Privacy &
   Security → Accessibility so the helper can read and replace the selected
   text.

5. Select text in any app and press **Cmd+Shift+.** to open the results panel.

## Privacy and network notes

- Neither lane sends telemetry, analytics, or crash reports.
- The offline-only lane makes no runtime network calls.
- The engine-backed lane talks to the local engine on `127.0.0.1`.
  LanguageTool runs locally. Optional AI features use the model proxy you
  configure, so review that proxy's privacy behavior before enabling them.

See [Privacy](PRIVACY.md) for the offline-product privacy statement,
[DEVBOX.md](DEVBOX.md) for fresh-machine setup, and
[../packages/engine/README.md](../packages/engine/README.md) for engine service
management.
