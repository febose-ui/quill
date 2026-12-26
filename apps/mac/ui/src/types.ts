/**
 * Public prop types for the Mac results panel.
 *
 * Shared issue/category types come from `@quill/core`. The readability summary
 * is intentionally a small structural shape so the panel does not depend on a
 * specific version of the readability subsystem; the lead can pass any object
 * carrying these optional numeric fields.
 */
import type { Category, Issue, Replacement } from '@quill/core';

/** A minimal, structural view of the readability analysis the panel can show. */
export interface ReadabilitySummary {
  /** Flesch Reading Ease score (higher is easier). */
  fleschReadingEase?: number;
  /** Flesch-Kincaid grade level. */
  fleschKincaidGrade?: number;
  /** Optional pre-computed human label, e.g. "Easy". */
  label?: string;
}

/** Callbacks the host shell wires up to apply or dismiss suggestions. */
export interface ResultsPanelHandlers {
  /** Apply a specific replacement for an issue. */
  onApply: (issue: Issue, replacement: Replacement) => void;
  /** Dismiss / ignore an issue. */
  onIgnore: (issue: Issue) => void;
  /** Optionally add a word (usually a misspelling) to the personal dictionary. */
  onAddToDictionary?: (word: string) => void;
}

/** Props accepted by the {@link ResultsPanel} component. */
export interface ResultsPanelProps extends ResultsPanelHandlers {
  /** Issues to display, in any order. They are grouped by category internally. */
  issues: Issue[];
  /** Optional readability analysis. `null`/`undefined` renders a placeholder. */
  readability?: ReadabilitySummary | null;
  /** `false` before there is anything to check, so an empty box is not praised. */
  hasText?: boolean;
}

/** A category bucket ready for rendering. */
export interface IssueGroup {
  category: Category;
  label: string;
  issues: Issue[];
}
