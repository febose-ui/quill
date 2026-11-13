// Every Google Docs DOM selector and timing constant the gdocs module relies on,
// in one place. Docs is a closed, frequently changing app: when something breaks
// on the real site, this is the file to update. Selectors are lists of
// alternatives (comma-joined CSS), tried as one query.
//
// None of these were verified against live Google Docs in the environment the
// module was written in (no signed-in session); they reflect Docs' publicly
// observable structure and are exercised against test/fixtures/gdocs.html.
// See docs/extension/GOOGLE_DOCS.md.

export const SEL = {
  /** Hidden same-origin iframe Docs routes keyboard / clipboard input through. */
  textEventIframe: "iframe.docs-texteventtarget-iframe",
  /** The contenteditable inside that iframe (falls back to its <body>). */
  textEventEditable: "[contenteditable='true'], [contenteditable='']",

  // ---- strategy (a): text the page itself exposes in the DOM
  /** Annotated canvas (accessibility layer over the canvas tiles): one group per paragraph. */
  annotatedParagraph: ".kix-canvas-tile-content g[role='paragraph'], svg.kix-canvas-tile-content g[role='paragraph']",
  /** Text runs inside a paragraph group, text in aria-label. */
  annotatedRun: "rect[aria-label], [data-text-run][aria-label]",
  /** Runs without paragraph grouping (older annotated builds). */
  annotatedRunLoose: ".kix-canvas-tile-content rect[aria-label]",
  /** Legacy HTML renderer. */
  legacyParagraph: ".kix-paragraphrenderer",
  legacyLine: ".kix-lineview",
  legacyWord: ".kix-wordhtmlgenerator-word-node",

  // ---- Find (inline find bar, Ctrl/Cmd+F)
  findBar: "#docs-findbar-id, .docs-findinput-container",
  findBarInput: ".docs-findinput-input, input[aria-label='Find in document']",
  findBarCount: ".docs-findinput-count",
  findBarNext: ".docs-findinput-button-next",
  findBarClose: ".docs-findinput-button-close",

  // ---- Find and replace dialog (Edit menu), used when the shortcut didn't open Find
  editMenu: "#docs-edit-menu",
  menuItem: ".goog-menuitem, [role='menuitem']",
  findMenuLabel: /^\s*find and replace/i,
  findDialog: ".docs-findandreplacedialog",
  findDialogInput: "#docs-findandreplacedialog-input, .docs-findandreplacedialog input[type='text']",
  findDialogCount: ".docs-findandreplacedialog-count",
  findDialogNext: "#docs-findandreplacedialog-button-next",
  findDialogClose: ".modal-dialog-title-close",
} as const;

export const TIMING = {
  /** Re-read cadence while the document is focused or changing. */
  pollMs: 2000,
  /** Quick re-read after a keystroke / mouse-up / mirror mutation (DOM and selection strategies). */
  activityReadMs: 500,
  /** Keep polling the export endpoint this long after the last activity (autosave lag). */
  exportActiveWindowMs: 15000,
  /** When idle but focused, refresh the export at most this often. */
  exportIdleRefreshMs: 30000,
  /** After an export failure, wait this long before trying the endpoint again (unless forced). */
  exportRetryAfterFailMs: 60000,
  exportRetryAfterOfflineMs: 10000,
  exportTimeoutMs: 10000,
  /** Wait for the find bar to appear after dispatching the shortcut. */
  findOpenMs: 1200,
  /** Wait for the menu / dialog path. */
  menuOpenMs: 1500,
  /** Wait for the "1 of 3" match counter to update after typing / next. */
  findCountMs: 1500,
  /** Small settle delay after UI actions so Docs' own handlers run. */
  settleMs: 120,
  /** Verifying an applied fix by re-reading the page DOM. */
  verifyDomMs: 3000,
  /** Verifying via export (has to wait for Docs to autosave). */
  verifyExportMs: 12000,
  verifyExportEveryMs: 1000,
} as const;

/** Longest text sent to the engine in one check (very large docs are checked from the top). */
export const MAX_CHECK_CHARS = 60000;
