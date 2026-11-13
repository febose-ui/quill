#!/usr/bin/env node
// Bundles the editor fixture apps (real React / ProseMirror / Lexical / Slate /
// Draft.js) and the in-page adapter test bundle into test/fixtures/.built/editors/.
// Each entry becomes one IIFE so a fixture page loads it with a plain <script>.
//
//   node test/fixtures/build-editors.mjs          # build if sources changed
//   node test/fixtures/build-editors.mjs --force  # always rebuild
//
// Also importable: `ensureEditorsBuilt()` is safe to call from several Playwright
// workers at once (a lock directory serialises builds; a stamp skips fresh ones).
import { build } from "vite";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(here, "../..");
const SRC = join(here, "editors/src");
export const BUILT = join(here, ".built/editors");
const LOCK = join(here, ".built/editors.lock");
const STAMP = join(BUILT, ".stamp.json");

/** name -> entry file (relative to editors/src) and JSX flavour. */
export const ENTRIES = {
  "react-fields": { entry: "react-fields.jsx", jsx: "react" },
  prosemirror: { entry: "prosemirror.js" },
  lexical: { entry: "lexical.js" },
  slate: { entry: "slate.jsx", jsx: "react" },
  draft: { entry: "draft.jsx", jsx: "react" },
  "dom-editors": { entry: "dom-editors.js" },
  adapters: { entry: "adapters-entry.ts" },
};

async function newestMtime(dir) {
  let newest = 0;
  if (!existsSync(dir)) return 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) newest = Math.max(newest, await newestMtime(p));
    else newest = Math.max(newest, (await stat(p)).mtimeMs);
  }
  return newest;
}

async function sourceStamp() {
  const parts = await Promise.all([
    newestMtime(SRC),
    newestMtime(join(PKG, "src/content/adapters")),
    newestMtime(join(PKG, "src/shared")),
    stat(fileURLToPath(import.meta.url)).then((s) => s.mtimeMs),
    stat(join(PKG, "package.json")).then((s) => s.mtimeMs),
  ]);
  return Math.max(...parts);
}

async function isFresh() {
  try {
    const st = JSON.parse(await readFile(STAMP, "utf8"));
    if (st.source !== (await sourceStamp())) return false;
    for (const name of Object.keys(ENTRIES)) if (!existsSync(join(BUILT, `${name}.js`))) return false;
    return true;
  } catch {
    return false;
  }
}

async function buildOne(name, { entry, jsx }) {
  await build({
    configFile: false,
    logLevel: "warn",
    root: PKG,
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      global: "globalThis",
    },
    esbuild: jsx === "react" ? { jsx: "automatic", jsxImportSource: "react" } : {},
    build: {
      outDir: BUILT,
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      target: "chrome116",
      lib: { entry: join(SRC, entry), formats: ["iife"], name: `QuillFixture_${name.replace(/\W/g, "_")}`, fileName: () => `${name}.js` },
      rollupOptions: { output: { inlineDynamicImports: true } },
      cssCodeSplit: false,
    },
  });
}

export async function buildEditors({ force = false, quiet = false } = {}) {
  if (!force && (await isFresh())) return false;
  const t0 = Date.now();
  await mkdir(BUILT, { recursive: true });
  // .built/ is generated: keep it out of git without touching the repo's .gitignore.
  await writeFile(join(here, ".built/.gitignore"), "*\n");
  const source = await sourceStamp();
  for (const [name, spec] of Object.entries(ENTRIES)) await buildOne(name, spec);
  await writeFile(STAMP, JSON.stringify({ source, builtAt: Date.now() }));
  if (!quiet) console.log(`[editors] built ${Object.keys(ENTRIES).length} fixture bundles into ${BUILT} in ${Date.now() - t0} ms`);
  return true;
}

/** Build once even when several processes ask at the same time. */
export async function ensureEditorsBuilt({ quiet = true } = {}) {
  await mkdir(dirname(LOCK), { recursive: true });
  const deadline = Date.now() + 180_000;
  for (;;) {
    try {
      await mkdir(LOCK);
      break;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
      // A crashed builder leaves the lock behind: break it after 2 minutes.
      try {
        const st = await stat(LOCK);
        if (Date.now() - st.mtimeMs > 120_000) { await rm(LOCK, { recursive: true, force: true }); continue; }
      } catch { continue; }
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${LOCK}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  try {
    return await buildEditors({ quiet });
  } finally {
    await rm(LOCK, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--force")) await rm(STAMP, { force: true });
  ensureEditorsBuilt({ quiet: false }).then(
    (built) => { if (!built) console.log("[editors] fixture bundles are up to date"); },
    (e) => { console.error(e); process.exit(1); },
  );
}
