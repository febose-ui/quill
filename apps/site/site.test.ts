import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function readFile(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

function normalized(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// The claims the landing page, install guide, and privacy page must all state.
// ("AI slot coming later"/"AI not connected" were removed 2026-11-18: the local
// engine now provides AI rewrites, replies and the AI writing check.)
const requiredPhrases = [
  'free',
  'private',
  'open-source',
  'local-only',
  'no telemetry',
  'no network',
  'rule-based',
] as const;

const claimFiles = [
  'apps/site/index.html',
  'apps/site/install.html',
  'apps/site/privacy.html',
  'docs/README.md',
  'docs/INSTALL.md',
  'docs/PRIVACY.md',
] as const;

const htmlFiles = claimFiles.filter((file) => file.endsWith('.html'));

describe('site and documentation claims', () => {
  for (const file of claimFiles) {
    it(`${file} states every required claim`, () => {
      const text = normalized(readFile(file));
      for (const phrase of requiredPhrases) {
        expect(text, `${file} is missing "${phrase}"`).toContain(phrase);
      }
    });
  }

  for (const file of htmlFiles) {
    it(`${file} is a well-formed HTML document`, () => {
      const html = readFile(file).trim();
      expect(html.toLowerCase().startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('<html lang="en">');
      expect(html).toContain('</html>');
      expect(html).toContain('<head>');
      expect(html).toContain('</head>');
      expect(html).toContain('<body>');
      expect(html).toContain('</body>');
    });
  }

  it('the MIT LICENSE text is present', () => {
    const license = readFile('LICENSE');
    expect(license).toContain('MIT License');
    expect(license).toContain('Copyright (c)');
    expect(license).toContain('Permission is hereby granted, free of charge');
    expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
    expect(license).toContain('WITHOUT WARRANTY OF ANY KIND');
  });
});
