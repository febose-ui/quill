// Builds the unpacked extension into dist/:
//   pages (popup, sidepanel, options) as ES modules, content.js as one IIFE
//   (content scripts cannot be modules), background.js as one ES module.
import { build } from "vite";
import preact from "@preact/preset-vite";
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync, watch as fsWatch } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const out = process.env.QUILL_OUT ? resolve(process.env.QUILL_OUT) : join(root, "dist");
const watch = process.argv.includes("--watch");
const minify = !process.argv.includes("--no-minify");

const common = {
  configFile: false,
  logLevel: "warn",
  plugins: [preact()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  esbuild: { jsx: "automatic", jsxImportSource: "preact", legalComments: "none" },
};

async function buildPages() {
  const pages = ["popup", "sidepanel", "options"].filter((p) => existsSync(join(src, `${p}.html`)));
  if (!pages.length) return;
  await build({
    ...common,
    root: src,
    base: "./",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify,
      target: "chrome116",
      modulePreload: false,
      rollupOptions: {
        input: Object.fromEntries(pages.map((p) => [p, join(src, `${p}.html`)])),
        output: { entryFileNames: "pages/[name].js", chunkFileNames: "pages/[name]-[hash].js", assetFileNames: "pages/[name]-[hash][extname]" },
      },
    },
  });
}

async function buildScript(entry, name, format) {
  await build({
    ...common,
    root,
    build: {
      outDir: out,
      emptyOutDir: false,
      minify,
      target: "chrome116",
      lib: { entry: join(src, entry), formats: [format], name: "Quill_" + name, fileName: () => `${name}.js` },
      rollupOptions: { output: { inlineDynamicImports: true } },
      cssCodeSplit: false,
    },
  });
}

async function copyStatic() {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const manifest = JSON.parse(await readFile(join(src, "manifest.json"), "utf8"));
  manifest.version = pkg.version;
  await writeFile(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  const iconDir = join(src, "icons");
  await mkdir(join(out, "icons"), { recursive: true });
  if (existsSync(iconDir)) {
    for (const f of await readdir(iconDir)) if (/\.(png|svg)$/.test(f)) await copyFile(join(iconDir, f), join(out, "icons", f));
  }
}

async function buildAll() {
  const t0 = Date.now();
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await buildPages();
  await buildScript("content/index.ts", "content", "iife");
  await buildScript("background/index.ts", "background", "es");
  await copyStatic();
  console.log(`[quill] built ${out} in ${Date.now() - t0} ms`);
}

await buildAll();
if (watch) {
  let timer = null;
  fsWatch(src, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => buildAll().catch((e) => console.error(e)), 150);
  });
  console.log("[quill] watching src/ ...");
}
