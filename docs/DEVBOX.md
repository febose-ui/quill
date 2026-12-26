# Dev-box setup

This is the fresh-machine path for running Quill from GitHub. Clone into
`~/quill`: the copyable engine commands shown by the extension use that path.

## Requirements

- Git
- Node.js 22 or newer (Node 24 works) and npm
- pnpm 10; `corepack enable` is enough on most Node installations
- Java 17 or newer (OpenJDK 21 recommended) for the engine-backed lane
- `curl`, `unzip`, and either `sha256sum` (Linux) or `shasum` (macOS)
- About 2 GB of free disk for dependencies and the LanguageTool installation
- Chrome or Brave if you are loading the browser extension

AI features are optional. They require an OpenAI-compatible local model proxy
serving the model IDs configured in `packages/engine/src/config.ts`. Set
`QUILL_PROXY_BASE_URL` and `QUILL_PROXY_API_KEY`, or configure CLIProxyAPI.
Without a proxy, the engine still serves rules/LanguageTool checks and
`/health` correctly reports `ai:false`.

## Clone and install

```sh
git clone https://github.com/febose-ui/quill.git ~/quill
cd ~/quill
corepack enable
pnpm install
```

The repository is private, so use a GitHub account with access. `gh repo clone
febose-ui/quill ~/quill` also works after `gh auth login`.

## Run the engine-backed extension

This lane uses `packages/engine` plus `packages/extension`.

1. Download LanguageTool, build, and start the engine:

   ```sh
   cd ~/quill
   pnpm --filter engine run setup
   pnpm --filter engine build
   pnpm --filter engine start
   ```

   Keep that terminal open. In another terminal, check:

   ```sh
   curl -s http://127.0.0.1:8730/health
   ```

   A healthy rules-only result looks like
   `{"ok":true,"version":"0.1.0","rules":true,"ai":false}`. `ai` becomes true
   only when the configured model proxy is reachable.

2. Build the browser extension in a second terminal:

   ```sh
   cd ~/quill/packages/extension
   npm ci
   npm run build
   ```

   `packages/extension` intentionally uses npm and its own lockfile; it is not
   part of the root pnpm workspace.

3. Open `chrome://extensions` or `brave://extensions`, enable **Developer
   mode**, choose **Load unpacked**, and select:

   ```text
   ~/quill/packages/extension/dist
   ```

The engine listens only on `127.0.0.1`. On a remote headless dev box, either
run the browser on that machine or forward the port while loading a locally
built/copied extension:

```sh
ssh -N -L 8730:127.0.0.1:8730 user@devbox
```

## Run the offline-only extension

This lane uses `packages/core` plus `apps/extension`. It does not use the HTTP
engine, LanguageTool, or a model proxy.

```sh
cd ~/quill
pnpm check
pnpm --filter @quill/extension build
```

Load `~/quill/apps/extension/dist` as an unpacked extension.

## Verify a checkout

Run these serially on a small machine:

```sh
cd ~/quill
pnpm check
pnpm --filter engine build
pnpm --filter engine test

cd ~/quill/packages/extension
npm run typecheck
npm run build
```

The full `packages/extension` Playwright suite is `npm test`; it is much
heavier than the smoke verification above. It needs Playwright's Chromium
(`npx playwright install --with-deps chromium` in `packages/extension`) and a
running engine:

```sh
cd ~/quill/packages/extension
npx playwright test --workers=2                 # against the mock engine
QUILL_ENGINE=real npx playwright test --workers=2   # against the running engine
```

The offline extension's own browser specs need its build:

```sh
npx playwright test offline --workers=2
```

The two headless smokes run the built extensions in Chromium; point
`QUILL_BROWSER` at a Chromium or Chrome binary (on Linux the Playwright one
works) before `./verify-headless.sh`.

## Update an existing dev-box checkout

```sh
cd ~/quill
git pull --ff-only
pnpm install
pnpm --filter engine run setup
pnpm --filter engine build

cd ~/quill/packages/extension
npm ci
npm run build
```

Restart `pnpm --filter engine start` after updating. On macOS, the launchd
helper in `packages/engine/README.md` can keep the engine running; the Tauri
menu-bar app itself is macOS-only and is documented in `docs/INSTALL.md`.
