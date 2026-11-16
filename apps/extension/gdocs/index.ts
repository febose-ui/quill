/** Public surface of Quill's Google Docs prototype. */
export { isGoogleDocsUrl, isDocsChildFrameUrl, detectGdocsMode } from './detect';
export type { GdocsMode } from './detect';
export { normalizeDocText, readDomText, textEventTarget, readSelectionText } from './text';
export type { DomSource, DomRead } from './text';
export {
  findAllCI,
  queryWindows,
  planSelection,
  parseFindCount,
  relocate,
  truncateForCheck,
  buildIssueViews,
  buildFixPlan,
} from './logic';
export type { QueryWindow, SelectionPlan, LocatedText, GdocsIssueView, FixPlan } from './logic';
export { createGdocsAdapter } from './adapter';
export type { GdocsSource, GdocsSnapshot, GdocsAdapterOptions, GdocsAdapter } from './adapter';
export {
  applyFixWithFallback,
  copyReplacement,
  defaultDocsInputDriver,
  COPY_HINT,
} from './apply';
export type {
  ClipboardLike,
  DocsInputDriver,
  FixApplyOptions,
  FixApplyResult,
} from './apply';
export { DOCS_SELECTORS, DOCS_TIMING, DOCS_LIMITS, AI_STATUS_LABEL } from './selectors';
