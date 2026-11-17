/**
 * @quill/core/humanize — local, deterministic "make it sound human" rewrite.
 *
 * Public API:
 *   humanizeText(text): HumanizeResult
 *
 * A conservative, rule-based rewrite that reduces a few surface patterns.
 * It is not a detector evader and makes no claim about authorship. 100% local,
 * synchronous and deterministic — no model, SDK, network or telemetry.
 */

export {
  HUMANIZE_DISCLAIMER,
  computeEditableMask,
  humanizeText,
  removeHedgeBoilerplate,
  rewriteConnectives,
  rewriteContractions,
  rewriteFillers,
} from './humanize';

export type {
  FamilyOutcome,
  HumanizeChange,
  HumanizeReplacement,
  HumanizeResult,
} from './humanize';
