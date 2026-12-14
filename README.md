# Quill

Quill is a **free**, **private**, **open-source** writing assistant. This
repository contains two browser-extension lanes:

- **Engine-backed** — `packages/extension` talks to the local HTTP engine in
  `packages/engine` for LanguageTool checks, writing statistics, rewrites, and
  optional AI features through a local model proxy.
- **Offline-only** — `apps/extension` uses `packages/core` for deterministic,
  bundled spell/grammar/style checks with no engine and no runtime network
  access.

There is no telemetry in either lane. AI features are optional in the
engine-backed lane; exactly what a model proxy does with text is determined by
that proxy's configuration.

## Run it on a dev box

The fresh-machine setup is documented in [docs/DEVBOX.md](docs/DEVBOX.md). In
short:

```sh
git clone https://github.com/febose-ui/quill.git ~/quill
cd ~/quill
pnpm install
pnpm --filter engine run setup
pnpm --filter engine build
pnpm --filter engine start
```

Then build the engine-backed extension:

```sh
cd ~/quill/packages/extension
npm ci
npm run build
```

Load `packages/extension/dist` as an unpacked Chrome/Brave extension. For the
offline-only lane, run `pnpm --filter @quill/extension build` from the
repository root and load `apps/extension/dist` instead.

## Platforms

- **Chrome / Brave** — Manifest V3 extensions: the engine-backed lane in
  `packages/extension` and the offline-only lane in `apps/extension`.
- **macOS** — a menu-bar app built with Tauri plus a Swift accessibility helper
  (global shortcut **Cmd+Shift+.**). The desktop shell is macOS-only.

## Documentation

- [Dev-box setup](docs/DEVBOX.md) — fresh clone, engine, extension, and update
  commands.
- [Overview](docs/README.md) — what Quill is and what it checks.
- [Installation](docs/INSTALL.md) — platform installation details.
- [Privacy](docs/PRIVACY.md) — what Quill does (and does not) do with your data.
- [Specification](docs/SPEC.md) — the historical offline-product specification.
- [Engine README](packages/engine/README.md) — local engine setup and service
  management.

## Development

Quill uses a pnpm workspace for `packages/core`, `packages/engine`, and
`apps/*`. Install dependencies and run the root gate with:

```sh
pnpm install
pnpm check
```

`pnpm check` runs the TypeScript typecheck, ESLint, and the Vitest suite for
the root workspace. Engine-specific checks are:

```sh
pnpm --filter engine build
pnpm --filter engine test
```

`packages/extension` is intentionally separate and uses npm:

```sh
cd packages/extension
npm ci
npm run typecheck
npm run build
```

Use `pnpm install --offline` only after the machine's pnpm store has already
been populated; a fresh clone normally needs the network-enabled `pnpm install`
above.

## License

Quill is released under the [MIT License](LICENSE).
