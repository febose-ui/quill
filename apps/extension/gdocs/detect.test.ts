import { describe, expect, it } from 'vitest';
import { detectGdocsMode, isDocsChildFrameUrl, isGoogleDocsUrl } from './detect';

describe('Google Docs detection', () => {
  it('accepts document URLs, including multi-account paths', () => {
    expect(isGoogleDocsUrl('https://docs.google.com/document/d/abc123/edit')).toBe(true);
    expect(isGoogleDocsUrl('https://docs.google.com/document/u/1/d/abc123/edit?usp=sharing')).toBe(
      true,
    );
  });

  it('rejects other Google apps, other hosts and malformed input', () => {
    expect(isGoogleDocsUrl('https://docs.google.com/spreadsheets/d/abc/edit')).toBe(false);
    expect(isGoogleDocsUrl('https://example.com/document/d/abc/edit')).toBe(false);
    expect(isGoogleDocsUrl('not a url')).toBe(false);
  });

  it('keeps Docs hidden input frames silent', () => {
    expect(isDocsChildFrameUrl('about:blank')).toBe(true);
    expect(detectGdocsMode('about:blank')).toBe('child-frame');
    expect(detectGdocsMode('about:blank#document')).toBe('child-frame');
    expect(detectGdocsMode('https://docs.google.com/document/d/abc/edit')).toBe('document');
    expect(detectGdocsMode('https://example.com')).toBe('other');
  });
});
