/**
 * Offline MV3 build for Quill.
 *
 * Plain Node script (no extra dependencies): esbuild is a root devDependency
 * and is bundled on disk, so this never touches the network. It:
 *   1. compiles content/index.ts and content/entry.ts as classic content
 *      scripts (IIFE),
 *   2. compiles background/index.ts and every popup/, cards/ and sidepanel/ source file
 *      as ES modules,
 *   3. copies static assets (manifest.json, HTML, CSS, icons, ...), and
 *   4. rewrites .ts/.tsx references in the *copied* manifest and HTML to .js
 *      so the dist folder is directly loadable as an unpacked extension.
 *
 * The source manifest.json (lead-owned) is never modified.
 *
 * Usage: node apps/extension/scripts/build.mjs
 */
import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.resolve(scriptDir, '..');
const outDir = path.join(extensionDir, 'dist');

/** Recursively list files below `dir`, returned as repo-relative POSIX paths. */
async function listFiles(dir, base = dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await listFiles(full, base)));
    } else if (entry.isFile()) {
      found.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return found;
}

/** True for a compilable TypeScript source (tests and declarations excluded). */
function isSourceFile(rel) {
  return (
    /\.tsx?$/.test(rel) &&
    !/\.d\.ts$/.test(rel) &&
    !/\.test\.tsx?$/.test(rel) &&
    !/(^|\/)fixtures?(\/|\.|$)/.test(rel)
  );
}

/** Point a source path at the JS that esbuild emits next to it. */
function toJs(asset) {
  return asset.replace(/\.tsx?$/, '.js');
}

/** Rewrite entry paths in the dist copy of the manifest. HTML/CSS stay put. */
function rewriteManifest(manifest) {
  const result = JSON.parse(JSON.stringify(manifest));
  if (typeof result.background?.service_worker === 'string') {
    result.background.service_worker = toJs(result.background.service_worker);
  }
  if (Array.isArray(result.content_scripts)) {
    for (const script of result.content_scripts) {
      if (Array.isArray(script.js)) script.js = script.js.map(toJs);
    }
  }
  return result;
}

/** Rewrite `<script src="./thing.tsx">` to the compiled `.js` file. */
function rewriteHtml(html) {
  return html.replace(/(src\s*=\s*["'])([^"']+)\.tsx?\1/gi, '$1$2.js$1');
}

/**
 * esbuild has no notion of Vite's `?raw` import suffix. The spell checker
 * imports Hunspell `.aff`/`.dic` files as `...?raw` so Vite/Vitest inline them
 * as strings. This plugin strips that query and lets esbuild resolve the real
 * file; the `text` loader below then inlines its contents. Everything stays
 * offline — no fetch, no HTTP, no runtime file access.
 */
const rawTextImports = {
  name: 'quill-raw-text-imports',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, async (args) => {
      const cleanPath = args.path.replace(/\?raw$/, '');
      // Re-run esbuild's normal resolution on the query-free specifier so both
      // relative paths and bare package imports (e.g. dictionary-en-gb/index.dic)
      // resolve correctly from the importing module. build.resolve is async.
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

const files = await listFiles(extensionDir);

// Fixed entry points plus every top-level UI module the HTML can import.
// content/entry.ts calls start() on load; the manifest points at it so the
// built content/entry.js auto-starts the controller.
const entries = [
  ...['background/index.ts', 'content/index.ts', 'content/entry.ts'].filter((rel) =>
    files.includes(rel),
  ),
  ...files.filter((rel) => /^(popup|cards|sidepanel)\//.test(rel) && isSourceFile(rel)),
].filter((rel, index, all) => all.indexOf(rel) === index);

// Start from a clean dist directory so stale files never ship.
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

// Copy static assets. TypeScript sources are compiled instead of copied, and
// build/tooling files have no place in a shipped extension.
const skipStatic = (rel) =>
  /\.tsx?$/.test(rel) ||
  rel.startsWith('scripts/') ||
  rel === 'package.json' ||
  rel === 'tsconfig.json' ||
  rel.startsWith('.') ||
  rel.includes('/.');

for (const rel of files) {
  if (skipStatic(rel)) continue;
  const destination = path.join(outDir, rel);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(extensionDir, rel), destination);
}

// Content scripts are classic scripts; the worker and UI modules are ESM
// (manifest.json declares "type": "module" for the service worker).
const common = {
  absWorkingDir: extensionDir,
  outdir: outDir,
  outbase: extensionDir,
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  // Inline Hunspell dictionary files as strings (the text loader turns each
  // .aff/.dic file into its raw contents, matching Vite's `?raw` semantics).
  loader: { '.aff': 'text', '.dic': 'text' },
  plugins: [rawTextImports],
};

const contentEntries = entries.filter((rel) => rel.startsWith('content/'));
const moduleEntries = entries.filter((rel) => !rel.startsWith('content/'));

if (contentEntries.length > 0) {
  await build({
    ...common,
    entryPoints: contentEntries.map((rel) => path.join(extensionDir, rel)),
    format: 'iife',
  });
}

if (moduleEntries.length > 0) {
  await build({
    ...common,
    entryPoints: moduleEntries.map((rel) => path.join(extensionDir, rel)),
    format: 'esm',
  });
}

// Patch the copied manifest so Chrome loads the generated JS, not the TS.
const manifestPath = path.join(outDir, 'manifest.json');
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeFile(manifestPath, `${JSON.stringify(rewriteManifest(manifest), null, 2)}\n`);
}

// Do the same for HTML script tags that point at TS sources.
for (const rel of files.filter((file) => file.endsWith('.html'))) {
  const htmlPath = path.join(outDir, rel);
  const html = await readFile(htmlPath, 'utf8');
  await writeFile(htmlPath, rewriteHtml(html));
}
