import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const siteDir = dirname(fileURLToPath(import.meta.url));

const pages = ['index.html', 'install.html', 'privacy.html', 'docs.html'] as const;

function readPage(page: string): string {
  return readFileSync(join(siteDir, page), 'utf8');
}

/** First capture group of `pattern` in `text`, trimmed, or an empty string. */
function captured(pattern: RegExp, text: string): string {
  return pattern.exec(text)?.[1]?.trim() ?? '';
}

describe('static site accessibility and offline assets', () => {
  for (const page of pages) {
    describe(page, () => {
      const html = readPage(page);
      const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] ?? '';

      it('has a non-empty <title>', () => {
        const title = captured(/<title\b[^>]*>([\s\S]*?)<\/title>/i, html);
        expect(title, `${page} is missing a non-empty <title>`).not.toBe('');
      });

      it('declares a non-empty lang attribute on <html>', () => {
        const lang = captured(/\blang\s*=\s*["']?([^"'\s>]+)["']?/i, htmlTag);
        expect(lang, `${page} is missing <html lang="...">`).not.toBe('');
      });

      it('has at least one <main> or <header> landmark', () => {
        expect(
          /<(?:main|header)\b[^>]*>/i.test(html),
          `${page} has no <main> or <header> landmark`,
        ).toBe(true);
      });

      it('has at least one heading', () => {
        expect(/<h[1-6]\b[^>]*>/i.test(html), `${page} has no <h1>-<h6> heading`).toBe(true);
      });

      it('lets a keyboard user scroll every command block', () => {
        for (const tag of html.match(/<pre\b[^>]*>/gi) ?? []) {
          expect(tag, `${page} has a <pre> without tabindex="0"`).toMatch(
            /\btabindex\s*=\s*["']?0["']?/i,
          );
        }
      });

      it('has no remote src/href assets', () => {
        expect(
          /\s(?:src|href)\s*=\s*["']?\s*https?:\/\//i.test(html),
          `${page} references a remote src/href (http:// or https://)`,
        ).toBe(false);
      });

      it('has no remote font or @import URLs', () => {
        expect(/@import\b[^;]*https?:\/\//i.test(html), `${page} contains a remote @import`).toBe(
          false,
        );
        expect(
          /url\(\s*["']?\s*https?:\/\//i.test(html),
          `${page} contains a remote url(...) reference`,
        ).toBe(false);
      });
    });
  }
});
