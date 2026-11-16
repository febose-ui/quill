/**
 * Narrow, offline detection of Google Docs pages. We deliberately check only
 * the URL structure of the top document frame: Docs' hidden text-event iframe
 * is `about:blank` and must stay silent so we never double-handle keystrokes.
 */

const DOCS_HOST = 'docs.google.com';
const DOC_PATH = /^\/document\/(?:u\/\d+\/)?d\/[^/]+/;

/** True for `docs.google.com/document/d/<id>...`, false for everything else. */
export function isGoogleDocsUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.hostname === DOCS_HOST && DOC_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

/** Docs' hidden input iframe is a blank same-origin frame, not a document. */
export function isDocsChildFrameUrl(rawUrl: string): boolean {
  return rawUrl === 'about:blank' || rawUrl.startsWith('about:blank#');
}

export type GdocsMode = 'document' | 'child-frame' | 'other';

export function detectGdocsMode(rawUrl: string): GdocsMode {
  if (isDocsChildFrameUrl(rawUrl)) return 'child-frame';
  return isGoogleDocsUrl(rawUrl) ? 'document' : 'other';
}
