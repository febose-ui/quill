/**
 * Deterministic, offline rewrite provider for the side panel.
 *
 * It implements the existing `Provider` seam but never calls a model or the
 * network. Rewrites are produced by applying the current issue fixes to a copy
 * of the text, then one small, well-defined style transform. The panel keeps
 * full control: callers inject it (or any other `Provider`) into
 * `renderSidepanel`.
 */
import type { InsightsPayload, Issue, WritingGoals } from '@quill/core';
import type { Provider } from '@quill/core/ai/Provider';

/** Placeholder shown before the user asks for a rewrite/tone description. */
export const REWRITE_PLACEHOLDER = 'Ready to suggest a cleaner version.';
/** Shown when a deterministic rewrite makes no change to the text. */
export const REWRITE_NO_CHANGE = 'No changes suggested — this reads well.';
/** Shown when a provider call fails. */
export const REWRITE_ERROR = 'Rewrite unavailable right now.';

export interface SmartRewriteContext {
  issues: Issue[];
  insights: InsightsPayload | null;
  goals: WritingGoals;
}

export interface SmartRewriteProviderOptions {
  /** Read the freshest panel data at call time, not at construction time. */
  getContext: () => SmartRewriteContext;
}

/** Common filler phrases removed by the "concise" style (local word list). */
const CONCISE_PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat this point in time\b/gi, 'now'],
  [/\bfor the purpose of\b/gi, 'for'],
  [/\bhas the ability to\b/gi, 'can'],
];

/** Contractions expanded by the "formal" style. */
const FORMAL_CONTRACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdon't\b/gi, 'do not'],
  [/\bcan't\b/gi, 'cannot'],
  [/\bwon't\b/gi, 'will not'],
  [/\bit's\b/gi, 'it is'],
  [/\bwe're\b/gi, 'we are'],
  [/\byou're\b/gi, 'you are'],
  [/\bi'm\b/gi, 'I am'],
  [/\bthey're\b/gi, 'they are'],
];

/**
 * Apply the first safe replacement of each fixable issue, right to left so
 * earlier offsets stay valid. Overlapping or stale issues are skipped, and the
 * source slice is verified before it is changed (the text may have moved on).
 */
export function applyIssueFixes(text: string, issues: readonly Issue[]): string {
  const fixable = issues
    .filter(
      (issue) =>
        issue.replacements.length > 0 &&
        Number.isInteger(issue.start) &&
        Number.isInteger(issue.end) &&
        issue.start >= 0 &&
        issue.start < issue.end &&
        issue.end <= text.length &&
        text.slice(issue.start, issue.end) === issue.original,
    )
    .sort((a, b) => b.start - a.start);

  let result = text;
  let lowestAppliedStart = text.length;
  for (const issue of fixable) {
    if (issue.end > lowestAppliedStart) continue; // overlaps an applied fix
    const replacement = issue.replacements[0];
    if (!replacement || replacement.value === issue.original) continue;
    result = result.slice(0, issue.start) + replacement.value + result.slice(issue.end);
    lowestAppliedStart = issue.start;
  }
  return result;
}

/** Apply the small, deterministic transform associated with a style. */
export function applyStyle(text: string, style: string): string {
  let result = text;
  if (style === 'concise') {
    for (const [pattern, replacement] of CONCISE_PHRASES)
      result = result.replace(pattern, replacement);
  } else if (style === 'formal') {
    for (const [pattern, replacement] of FORMAL_CONTRACTIONS)
      result = result.replace(pattern, replacement);
  }
  // 'friendly' deliberately makes no mechanical change; the issue fixes above
  // still apply. Keeping it a no-op avoids inventing meaning the local rules
  // cannot justify.

  // The phrase/contraction tables match case-insensitively, so restore the
  // capitalisation of the first letter when the source sentence had one.
  if (
    result.length > 0 &&
    text.charAt(0) === text.charAt(0).toUpperCase() &&
    result.charAt(0) === result.charAt(0).toLowerCase()
  ) {
    result = result.charAt(0).toUpperCase() + result.slice(1);
  }
  return result;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1);
}

/** Build a rewrite provider backed by the panel's current issues and insights. */
export function createSmartRewriteProvider(options: SmartRewriteProviderOptions): Provider {
  return {
    async rewrite(text: string, style: string): Promise<string> {
      const { issues } = options.getContext();
      return applyStyle(applyIssueFixes(text, issues), style);
    },
    async tone(text: string): Promise<string> {
      void text; // tone is derived from the locally detected result, not the raw text
      const { insights } = options.getContext();
      if (!insights) return 'Tone appears after a check.';
      const { label, confidence, evidence } = insights.tone;
      const percent = Math.round((Number.isFinite(confidence) ? confidence : 0) * 100);
      const evidenceText = evidence.length ? ` Evidence: ${evidence.join(', ')}.` : '';
      return `${capitalize(label)} (${percent}% confidence).${evidenceText}`;
    },
  };
}
