/**
 * Offline esbuild for the Mac Tauri webview.
 *
 * esbuild is already a root devDependency, so this script needs no install and
 * touches no network. It bundles `entry.ts` together with both Preact panels
 * into a single self-contained IIFE, then copies the local HTML/CSS next to it.
 * The output directory is the `distDir` configured in `src-tauri/tauri.conf.json`.
 *
 * Usage: node apps/mac/webview/build.mjs
 */
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(dir, 'dist');

/**
 * The offline spell checker imports Hunspell `.aff`/`.dic` files with Vite's
 * `?raw` suffix. esbuild has no such concept, so strip the query and let it
 * resolve the real file; the `text` loader below inlines its contents as a
 * string. Everything stays offline — no fetch, no HTTP, no runtime file I/O.
 */
const rawTextImports = {
  name: 'quill-raw-text-imports',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, async (args) => {
      const cleanPath = args.path.replace(/\?raw$/, '');
      const resolved = await build.resolve(cleanPath, {
        resolveDir: args.resolveDir,
        kind: args.kind,
        importer: args.importer,
      });
      if (resolved.errors.length > 0) return resolved;
      return { path: resolved.path, namespace: resolved.namespace };
    });
  },
};

// Start clean so stale bundles never ship.
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  absWorkingDir: dir,
  entryPoints: [path.join(dir, 'entry.ts')],
  outfile: path.join(outDir, 'webview.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  // Inline Hunspell dictionaries as strings (matches Vite's `?raw` semantics).
  loader: { '.aff': 'text', '.dic': 'text' },
  plugins: [rawTextImports],
  // Resolve the workspace `@quill/*` path aliases declared in tsconfig.base.json.
  tsconfig: path.join(dir, '..', 'tsconfig.json'),
});

for (const asset of ['index.html', 'webview.css']) {
  await cp(path.join(dir, asset), path.join(outDir, asset));
}
