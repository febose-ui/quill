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
});

for (const asset of ['index.html', 'webview.css']) {
  await cp(path.join(dir, asset), path.join(outDir, asset));
}
