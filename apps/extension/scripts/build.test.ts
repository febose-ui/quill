import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

const buildSource = readRepoFile('apps/extension/scripts/build.mjs');

describe('extension build script', () => {
  it('inlines Hunspell dictionaries with the esbuild text loader', () => {
    expect(buildSource).toContain('loader:');
    expect(buildSource).toContain("'.aff': 'text'");
    expect(buildSource).toContain("'.dic': 'text'");
  });

  it('strips Vite ?raw import queries before esbuild resolves them', () => {
    expect(buildSource).toContain('?raw');
    expect(buildSource).toContain('onResolve');
    expect(buildSource).toContain('\\?raw$');
    expect(buildSource).toContain("replace(/\\?raw$/, '')");
    // build.resolve() is async; the plugin must await it before reading errors.
    expect(buildSource).toMatch(/async \(args\) =>/);
    expect(buildSource).toContain('await build.resolve(');
  });

  it('wires the raw-text plugin into the shared esbuild config', () => {
    expect(buildSource).toContain('plugins: [rawTextImports]');
  });

  it('builds the auto-start content entry', () => {
    expect(buildSource).toContain("'content/entry.ts'");
  });

  it('stays offline (no network code in the build)', () => {
    expect(buildSource).not.toMatch(/\bfetch\s*\(/);
    expect(buildSource).not.toContain('XMLHttpRequest');
    expect(buildSource).not.toContain('WebSocket');
  });
});

describe('content auto-start entry', () => {
  const entrySource = readRepoFile('apps/extension/content/entry.ts');

  it('imports start() and calls it once on load', () => {
    expect(entrySource).toContain("import { start } from './index'");
    expect(entrySource).toMatch(/\bstart\(\);/);
  });

  it('does not mutate the passive controller', () => {
    const controllerSource = readRepoFile('apps/extension/content/index.ts');
    // index.ts exports start()/stop() but never calls start() itself.
    expect(controllerSource).toContain('export function start()');
    expect(controllerSource).not.toMatch(/^start\(\);$/m);
  });
});
