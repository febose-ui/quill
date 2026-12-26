/**
 * Public prop types for the Mac insights panel.
 *
 * The payload is the shared `InsightsPayload` contract from `@quill/core`. The
 * optional issue list and callbacks let the host shell attach actionable rows
 * to the otherwise read-only aggregate when it has a `CheckResult` available.
 */
import type { InsightsPayload, Issue, Replacement } from '@quill/core';

/** Optional callbacks the host shell wires up to apply or dismiss suggestions. */
export interface InsightsPanelHandlers {
  /** Apply a specific replacement for an issue. */
  onApply?: (issue: Issue, replacement: Replacement) => void;
  /** Dismiss / ignore an issue. */
  onIgnore?: (issue: Issue) => void;
}

/** Props accepted by the {@link InsightsPanel} component. */
export interface InsightsPanelProps extends InsightsPanelHandlers {
  /** The aggregate scores, tone, statistics and issue counts to display. */
  insights: InsightsPayload;
  /** Optional issues to render as actionable rows with Apply / Ignore buttons. */
  issues?: Issue[];
  /** `false` before there is anything to check, so an empty box is not praised. */
  hasText?: boolean;
}
