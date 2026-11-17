/**
 * Declarative, deterministic rule engine for grammar/style checks.
 *
 * The engine only orchestrates plain `Rule` values: it runs each rule against
 * the supplied context, reconciles the resulting issues, and returns a fresh
 * result. It never mutates the context, the rules, or any issue object.
 */
import type { CheckContext, CheckResult, Issue, Rule } from '@quill/core';
import { dedupeIssues, resolveOverlaps, sortIssues } from './issues';

/** A reusable engine bound to a fixed rule set. */
export interface GrammarEngine {
  check(context: CheckContext): CheckResult;
}

/**
 * Enforce the Issue contract before an issue can reach the overlay: offsets
 * must be integers inside the text, the range must be non-empty, and `original`
 * must be exactly the slice at those offsets. Malformed issues are dropped
 * rather than thrown on — checkers must never throw (BUGS... 9).
 */
function isValidIssue(issue: Issue, text: string): boolean {
  return (
    Number.isInteger(issue.start) &&
    Number.isInteger(issue.end) &&
    issue.start >= 0 &&
    issue.start < issue.end &&
    issue.end <= text.length &&
    issue.original === text.slice(issue.start, issue.end)
  );
}

/** Run a single rule, treating a throw or a malformed return as "no issues". */
function checkRule(rule: Rule, context: CheckContext): Issue[] {
  try {
    const found = rule.check(context);
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

/**
 * Run all rules against a context and return a sorted, de-duplicated,
 * overlap-free list of issues. The inputs are left untouched.
 */
export function runRules(context: CheckContext, rules: Rule[]): Issue[] {
  const collected: Issue[] = [];
  for (const rule of rules) {
    for (const issue of checkRule(rule, context)) {
      if (issue && isValidIssue(issue, context.text)) collected.push(issue);
    }
  }
  return sortIssues(resolveOverlaps(dedupeIssues(collected)));
}

/**
 * Create a reusable engine for a rule set. The rule list is snapshotted so a
 * later mutation of the caller's array cannot change the engine's behaviour.
 */
export function createEngine(rules: Rule[]): GrammarEngine {
  const engineRules = [...rules];
  return {
    check(context: CheckContext): CheckResult {
      return { text: context.text, issues: runRules(context, engineRules) };
    },
  };
}
