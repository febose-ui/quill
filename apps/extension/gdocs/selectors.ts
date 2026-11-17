/**
 * Every Google Docs DOM selector and tuning value used by the gdocs prototype
 * lives in this file. Docs is a closed app that changes without notice, so
 * when the real site changes this is the one file that needs updating.
 *
 * These selectors are read-only: nothing here mutates the page or talks to a
 * network. They are exercised against happy-dom fixtures in the tests.
 */
export const DOCS_SELECTORS = {
  /** Hidden same-origin iframe Docs routes keyboard and clipboard input through. */
  textEventIframe: 'iframe.docs-texteventtarget-iframe',
  /** The contenteditable inside that iframe (falls back to its <body>). */
  textEventEditable: "[contenteditable='true'], [contenteditable='']",

  // Strategy (a): text the page itself exposes in the DOM.
  /** Annotated canvas: one SVG group per paragraph. */
  annotatedParagraph:
    ".kix-canvas-tile-content g[role='paragraph'], svg.kix-canvas-tile-content g[role='paragraph']",
  /** Text runs inside an annotated paragraph; the text lives in aria-label. */
  annotatedRun: 'rect[aria-label], [data-text-run][aria-label]',
  /** Older annotated builds without paragraph grouping. */
  annotatedRunLoose: '.kix-canvas-tile-content rect[aria-label]',
  /** Legacy HTML renderer. */
  legacyParagraph: '.kix-paragraphrenderer',
  legacyLine: '.kix-lineview',
  legacyWord: '.kix-wordhtmlgenerator-word-node',
} as const;

/** How long to wait after a DOM/selection change before re-reading. */
export const DOCS_TIMING = {
  activityReadMs: 500,
} as const;

/** Bounds that keep checking responsive on very long documents. */
export const DOCS_LIMITS = {
  maxCheckChars: 60000,
  maxContextChars: 60,
  maxQueryChars: 90,
  maxContexts: 6,
} as const;

/** The literal label shown wherever an AI feature would appear. */
export const AI_STATUS_LABEL = 'AI not connected';
