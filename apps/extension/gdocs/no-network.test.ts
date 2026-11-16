import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const folder = fileURLToPath(new URL('.', import.meta.url));
const sourceFiles = readdirSync(folder).filter(
  (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
);

describe('Google Docs prototype stays offline', () => {
  it('ships no network API usage in source files', () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    const forbidden: RegExp[] = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /\baxios\b/,
      /\bsendBeacon\s*\(/,
      /\bEventSource\b/,
      /https?:\/\//,
    ];
    for (const file of sourceFiles) {
      const code = readFileSync(join(folder, file), 'utf8');
      for (const pattern of forbidden) {
        expect(code.match(pattern), `${file} should not contain ${String(pattern)}`).toBeNull();
      }
    }
  });
});
