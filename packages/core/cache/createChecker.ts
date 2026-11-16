import type { CheckResult, Checker, Issue } from '@quill/core';

/** Tunable behaviour for a checker created with {@link createChecker}. */
export interface CheckerOptions {
  /** Debounce delay in milliseconds. Defaults to 120. */
  debounceMs?: number;
  /** Maximum number of text -> result entries kept in the cache. Defaults to 64. */
  maxCacheSize?: number;
}

/** A raw check may return just the issues, or a full {@link CheckResult}. */
export type CheckOutput = Issue[] | CheckResult;

/**
 * The raw checking function supplied to {@link createChecker}.
 *
 * - `text` is the complete text to analyse; issue offsets are absolute.
 * - `fromIndex` is the start of the region that changed relative to the most
 *   recent cached text (always `0` for a full check). A raw check MAY use it to
 *   avoid re-analysing the unchanged prefix. If it returns issues before
 *   `fromIndex` they are deduplicated against the cached prefix issues.
 */
export type CheckFunction = (text: string, fromIndex: number) => CheckOutput;

const DEFAULT_DEBOUNCE_MS = 120;
const DEFAULT_MAX_CACHE_SIZE = 64;

function normalizeIssues(output: CheckOutput): Issue[] {
  return Array.isArray(output) ? output : output.issues;
}

function issueKey(issue: Issue): string {
  return `${issue.ruleId}\u0000${issue.start}\u0000${issue.end}\u0000${issue.original}`;
}

/**
 * Wrap a raw checking function in a debounced, cached, incremental {@link Checker}.
 *
 * - `request` is debounced; only the newest request is ever delivered.
 * - Results are cached by text, so an identical text never re-runs the check.
 * - When the new text starts with a previously cached text, the unchanged
 *   prefix issues are reused and the raw check is told where new content begins.
 * - `clear` removes every timer and cached entry, so no stale callback fires.
 */
export function createChecker(check: CheckFunction, options: CheckerOptions = {}): Checker {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const maxCacheSize = options.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE;

  const cache = new Map<string, CheckResult>();

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: {
    text: string;
    onResult: (result: CheckResult) => void;
  } | null = null;

  /** Longest cached key that is a prefix of `text`, or `null` if none. */
  function longestCachedPrefix(text: string): string | null {
    let best: string | null = null;
    for (const key of cache.keys()) {
      if (key.length <= text.length && text.startsWith(key)) {
        if (best === null || key.length > best.length) {
          best = key;
        }
      }
    }
    return best;
  }

  function compute(text: string): CheckResult {
    const cached = cache.get(text);
    if (cached !== undefined) {
      return cached;
    }

    const prefix = longestCachedPrefix(text);
    const fromIndex = prefix === null ? 0 : prefix.length;

    // Reuse every issue from the cached prefix. Do not filter by offset here:
    // an issue that straddles the changed boundary belongs to the merged result
    // and the final dedupe step removes any duplicate the raw check also finds.
    const baseIssues: Issue[] = [];
    if (prefix !== null) {
      const prefixResult = cache.get(prefix);
      if (prefixResult !== undefined) {
        baseIssues.push(...prefixResult.issues);
      }
    }

    // Ask the raw check for the new region. A checker may return issues for the
    // whole text; keep them all and let the dedupe step reconcile them.
    let freshIssues: Issue[];
    try {
      freshIssues = normalizeIssues(check(text, fromIndex));
    } catch {
      freshIssues = [];
    }
    const keptFresh = freshIssues;

    const seen = new Set<string>();
    const issues: Issue[] = [];
    for (const issue of [...baseIssues, ...keptFresh]) {
      const key = issueKey(issue);
      if (!seen.has(key)) {
        seen.add(key);
        issues.push(issue);
      }
    }

    const result: CheckResult = { text, issues };
    cache.set(text, result);

    // Bound the cache; the freshly added entry is the newest, so evict the oldest.
    if (cache.size > maxCacheSize) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }

    return result;
  }

  function flush(text: string): CheckResult {
    return compute(text);
  }

  function request(text: string, onResult: (result: CheckResult) => void): void {
    pending = { text, onResult };
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      const current = pending;
      pending = null;
      if (current === null) {
        return;
      }
      current.onResult(compute(current.text));
    }, debounceMs);
  }

  function clear(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
    cache.clear();
  }

  return { request, flush, clear };
}
