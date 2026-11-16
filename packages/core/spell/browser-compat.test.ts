import { describe, expect, it } from 'vitest';

/**
 * Guardrail for the MV3 browser build: every TypeScript source file in this
 * folder is read as plain text through the bundler's raw import glob, so the
 * check itself needs no filesystem access and stays browser-compatible.
 */
const sources = import.meta.glob('./*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const fileNames = Object.keys(sources);

// Forbidden tokens are assembled at runtime so this guardrail never stores
// them verbatim in its own source (which would otherwise flag itself).
const join = (...parts: string[]): string => parts.join('');
const builtinSpecifier = join('node', ':');
const networkTokens = [
  join('fet', 'ch('),
  join('XMLHttp', 'Request'),
  join('Web', 'Socket'),
  join('axios', '('),
  join('axios', '.'),
];

describe('spell folder browser compatibility', () => {
  it('inspects the shipped sources in this folder', () => {
    expect(fileNames).toContain('./index.ts');
    expect(fileNames).toContain('./env.d.ts');
    expect(fileNames.length).toBeGreaterThanOrEqual(2);
  });

  it('contains no built-in module specifiers in any folder source', () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, `${name} must not reference a built-in module`).not.toContain(
        builtinSpecifier,
      );
    }
  });

  it('contains no runtime network API usage in any folder source', () => {
    for (const [name, source] of Object.entries(sources)) {
      for (const token of networkTokens) {
        expect(source, `${name} must not use ${token}`).not.toContain(token);
      }
    }
  });

  it('loads both dictionaries and the engine through static imports', () => {
    const index = sources['./index.ts'] ?? '';
    for (const specifier of [
      'dictionary-en-gb/index.aff?raw',
      'dictionary-en-gb/index.dic?raw',
      'dictionary-en-us/index.aff?raw',
      'dictionary-en-us/index.dic?raw',
    ]) {
      expect(index).toContain(`'${specifier}'`);
    }
    expect(index).toContain("from 'nspell'");
  });

  it('declares the raw-query and engine modules locally', () => {
    const env = sources['./env.d.ts'] ?? '';
    expect(env).toContain("declare module '*?raw'");
    expect(env).toContain("declare module 'nspell'");
  });
});
