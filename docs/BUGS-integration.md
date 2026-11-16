# R7 — Integration / build bug sweep

Reviewer: R7 read-only sub-agent.
Target: base branch `quill-v2`, HEAD `7be5957f16a9856ca04beda9407473a545efd8d2`.
Worktree: isolated worktree of `/Users/ops/quill`.

## Scope & method

Read-only review of `apps/extension/manifest.json`,
`apps/extension/scripts/build.mjs`, `apps/mac/webview/build.mjs`, all
cross-package import contracts (`packages/core/package.json` exports, tsconfig
`paths`, vitest `resolve.alias`, the shared message union), file-ownership
boundaries, and the overall wiring of side-panel / Gmail / Docs / dictionary
assets.

I executed `pnpm run typecheck`, `pnpm run lint`, and `pnpm run test`
(**652 tests, all pass**), and ran both esbuild build scripts successfully after
temporarily linking the already-installed workspace `node_modules` into the
worktree (links and `dist/` outputs were removed before writing this report).
I also ran small Node probe scripts to verify package-subpath resolution and to
detect import cycles. No source, config, or test file was modified.

Total findings: **2** (0 blocker, 0 major, 2 minor).

---

## 1. MINOR — `@quill/core/ai/Provider` is imported by shipped source but missing from `packages/core/package.json` `exports`

**Exact location**

- `packages/core/package.json:8-24` — the `exports` map declares `"./ai": "./ai/Provider.ts"` (line 16) but has **no** `"./ai/Provider"` entry.
- `apps/extension/rewrite/renderRewriteCard.ts:9-10` — `import { NullProvider } from '@quill/core/ai/Provider';` and `import type { Provider } from '@quill/core/ai/Provider';`.
- `apps/extension/rewrite/renderRewriteCard.test.ts:3` — same subpath in a test import.

**What breaks**

`@quill/core/ai/Provider` is a valid subpath under the repo-local `paths`
(`tsconfig.base.json:19-21`) and vitest aliases (`vitest.config.ts:14-16`), so
tests and typecheck pass. It is **not** a valid subpath under standard Node /
package `exports` resolution. Any consumer that resolves `@quill/core` by
package name (a downstream package, an external bundler without these aliases,
or a future build step that drops the tsconfig-path plugin) fails with
`ERR_PACKAGE_PATH_NOT_EXPORTED`. The barrel `packages/core/ai/index.ts` exists
but is likewise unreachable as its own declared contract — `"./ai"` points
directly at `Provider.ts`, so the two declared public faces disagree with the
subpath actually used in source.

**How to reproduce**

From a throwaway dir containing a `node_modules/@quill/core` symlink to
`packages/core`:

```js
for (const s of ['@quill/core', '@quill/core/ai', '@quill/core/ai/Provider']) {
  try { console.log('OK  ', s, import.meta.resolve(s)); }
  catch (e) { console.log('FAIL', s, e.code); }
}
```

Observed output:

```
OK   @quill/core -> file://.../packages/core/src/index.ts
OK   @quill/core/ai -> file://.../packages/core/ai/Provider.ts
FAIL @quill/core/ai/Provider -> ERR_PACKAGE_PATH_NOT_EXPORTED
```

**Proposed fix**

Add `"./ai/Provider": "./ai/Provider.ts"` to `packages/core/package.json`
`exports` (or change the two imports in `renderRewriteCard.ts` and its test to
use `@quill/core/ai`, which is already exported). If the barrel is meant to be
the public face, point `"./ai"` at `"./ai/index.ts"` instead.

---

## 2. MINOR — build emits a test-only fixture (`sidepanel/fixtures.ts`) into the shipped extension

**Exact location**

- `apps/extension/scripts/build.mjs:44-46` (`isSourceFile`) and `:107` — every non-test `.ts`/`.tsx` under `popup/`, `cards/`, `sidepanel/` is treated as a production entry.
- `apps/extension/sidepanel/fixtures.ts` — "Shared, deterministic fixtures for the side-panel tests".

**What breaks**

`sidepanel/fixtures.ts` is imported only by tests
(`sidepanel/store.test.ts:4`, `sidepanel/index.test.ts:11`,
`sidepanel/ui.test.ts:5`) and contains sample issues, goals and analytics data.
Because `isSourceFile` excludes only `*.test.ts` and `*.d.ts`, the build compiles
it as a production ESM entry and copies `sidepanel/fixtures.js` (≈1.8 kB) into
`apps/extension/dist/sidepanel/`. This is dead weight in the shipped extension
and means test-only sample content travels to users. No runtime breakage, so
the severity is minor; the more general concern is that any future test helper
placed in these agent-owned folders will silently ship unless it ends in
`.test.ts`.

**How to reproduce**

Run `node apps/extension/scripts/build.mjs`, then
`ls apps/extension/dist/sidepanel/fixtures.js`. The file exists even though
nothing in the built graph imports it.

**Proposed fix**

Exclude test fixtures from the entry selection, e.g. add
`!/(^|\/)(fixtures?|__fixtures__|test|tests)(\/|$)/.test(rel)` to `isSourceFile`
(or move side-panel fixtures into a `*.test.ts`-only location). Keep the source
available to tests — the exclusion affects only the build's entry list.

---

## Verified correct

No blocker- or major-severity integration/build bug was found. The following
were checked and are correct at this HEAD:

- **Manifest references all exist.** `apps/extension/manifest.json` points at
  `background/index.ts`, `content/entry.ts`, `popup/popup.html`,
  `popup/options.html`, `sidepanel/sidepanel.html`. The build rewrites only the
  two `.ts` script paths (`:54-65`, `:168-173`), and every referenced file is
  present in `apps/extension/dist/`. HTML `src`/`href` refs (`./popup.js`,
  `./options.js`, `./index.js`, `./style.css`) all resolve in the dist tree.
- **Permissions and CSP are appropriate.** `host_permissions: []`, permissions
  limited to `storage`, `activeTab`, `scripting`, `sidePanel`;
  `content_security_policy.extension_pages = "script-src 'self'; object-src
  'self'"`. No inline scripts / event handlers exist in the extension HTML that
  CSP would block. `<all_urls>` in `content_scripts.matches` is a DOM-injection
  pattern, not a network host permission.
- **Side panel, Gmail and Docs are all bundled.** `sidepanel/index.js` is
  emitted and referenced by `sidepanel/sidepanel.html`; Gmail
  (`observeGmailCompose`) and Docs (`mountGdocsIntegration`) are imported by
  `content/entry.ts` and present in the IIFE `content/entry.js` (verified by
  grepping the emitted bundle for `ark-apa-container`, `docs.google.com`,
  `mountGdocsIntegration`, `createContractHandlers`).
- **`?raw` dictionary loader works offline.** The `rawTextImports` plugin
  (`build.mjs:79-96`) strips `?raw`, re-resolves via `build.resolve`, and the
  `loader: { '.aff': 'text', '.dic': 'text' }` rule (`build.mjs:145`) inlines the
  Hunspell files. `background/index.js` (≈1.3 MB) contains the dictionary text;
  no `fetch`/XHR/WebSocket/network code is present. The identical plugin is
  wired into `apps/mac/webview/build.mjs:25-39,57`.
- **Alias configs agree.** `tsconfig.base.json:18-22` (`@quill/core`,
  `@quill/core/*`, `@quill/extension/*`) matches `vitest.config.ts:8-21`. The
  mac webview build passes `apps/mac/tsconfig.json` explicitly
  (`apps/mac/webview/build.mjs:60`), so all three bundles resolve the same
  aliases. `pnpm run typecheck` is clean.
- **Messages contract is consistent.** The 16 `type` literals in
  `apps/extension/shared/messages.ts:40-63` exactly match the set of message
  types sent/handled across shipped code; no orphan or undeclared type was
  found. `background/index.ts:528-611` handles every inbound type.
- **No circular imports.** A Tarjan SCC scan over all non-test `.ts`/`.tsx`
  files under `apps/extension`, `apps/mac`, `apps/site`, `packages/core`
  (resolving the three workspace aliases) found **0** cycles.
- **All automated checks pass:** `pnpm run typecheck`, `pnpm run lint`, and
  `pnpm run test` (63 files / 652 tests). Both build scripts complete and
  produce loadable, self-contained output directories.
