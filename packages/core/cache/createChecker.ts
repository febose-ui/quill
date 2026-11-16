import type { CheckResult, Checker, Issue } from '@quill/core';

/** Tunable behaviour for a checker created with {@link createChecker}. */
export interface CheckerOptions {
  /** Debounce delay in milliseconds. Defaults to 120. */
  debounceMs?: number;
  /** Maximum number of text -> result entries kept in the cache. Defaults to 64. */
  maxCacheSize?: number;
  /**
   * Optional cache namespace / epoch. Called on every check; when its return
   * value changes, entries from the previous value are no longer visible.
   * A host can use this to invalidate cached results after a dictionary,
   * locale or option change. Defaults to a constant (no invalidation).
   */
  cacheKey?: () => string;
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

interface CacheEntry {
  /** Value of `cacheKey()` when this entry was computed. */
  scope: string;
  text: string;
  result: CheckResult;
}

function normalizeIssues(output: CheckOutput): Issue[] {
  return Array.isArray(output) ? output : output.issues;
}

function issueKey(issue: Issue): string {
  return `${issue.ruleId}\u0000${issue.start}\u0000${issue.end}\u0000${issue.original}`;
}

/** Two issues cover overlapping source ranges. */
function overlaps(a: Issue, b: Issue): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Build a detached, deeply immutable copy of a result. The copy is owned by the
 * cache, so neither the raw checker's objects nor caller mutation can poison
 * cached results. Freezing (rather than handing out a fresh clone per call)
 * also preserves result identity across repeated checks of the same text.
 */
function freezeResult(result: CheckResult): CheckResult {
  const issues: Issue[] = result.issues.map((issue) => {
    const replacements = (Array.isArray(issue.replacements) ? issue.replacements : []).map(
      (replacement) => Object.freeze({ ...replacement }),
    );
    Object.freeze(replacements);
    return Object.freeze({ ...issue, replacements });
  });
  Object.freeze(issues);
  return Object.freeze({ text: result.text, issues });
}

/**
 * Wrap a raw checking function in a debounced, cached, incremental {@link Checker}.
 *
 * - `request` is debounced; only the newest request is ever delivered.
 * - Results are cached by text (and by the optional `cacheKey` scope), so an
 *   identical text never re-runs the check.
 * - When the new text starts with a previously cached text, the unchanged
 *   prefix issues are reused and the raw check is told where new content begins.
 * - Fresh issues are authoritative: a cached prefix issue that a fresh issue
 *   overlaps is dropped, as is one whose source text no longer matches.
 * - `clear` removes every timer and cached entry, so no stale callback fires.
 */
export function createChecker(check: CheckFunction, options: CheckerOptions = {}): Checker {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const maxCacheSize = options.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE;

  const cache = new Map<string, CacheEntry>();

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: {
    text: string;
    onResult: (result: CheckResult) => void;
  } | null = null;

  function currentScope(): string {
    return options.cacheKey?.() ?? '';
  }

  function keyFor(scope: string, text: string): string {
    return `${scope}\u0000${text}`;
  }

  /** Longest cached entry in `scope` whose text is a prefix of `text`. */
  function longestCachedPrefix(text: string, scope: string): CacheEntry | null {
    let best: CacheEntry | null = null;
    for (const entry of cache.values()) {
      if (
        entry.scope === scope &&
        entry.text.length <= text.length &&
        text.startsWith(entry.text) &&
        (best === null || entry.text.length > best.text.length)
      ) {
        best = entry;
      }
    }
    return best;
  }

  function compute(text: string): CheckResult {
    const scope = currentScope();
    const key = keyFor(scope, text);
    const cached = cache.get(key);
    if (cached !== undefined) {
      return cached.result;
    }

    const prefix = longestCachedPrefix(text, scope);
    const fromIndex = prefix === null ? 0 : prefix.text.length;

    // Base issues are only useful for genuinely incremental checkers that
    // return issues for the changed region alone. They are revalidated below
    // before being merged with the fresh result.
    const baseIssues: Issue[] = prefix === null ? [] : [...prefix.result.issues];

    let freshIssues: Issue[];
    try {
      freshIssues = normalizeIssues(check(text, fromIndex));
    } catch {
      freshIssues = [];
    }

    const keptBase = baseIssues.filter(
      (issue) =>
        // A fresh full-text (or updated) issue supersedes the cached one, so
        // never keep an overlapping stale copy alongside it.
        !freshIssues.some((fresh) => overlaps(issue, fresh)) &&
        // Offsets can shift when trailing text changes; only reuse an issue
        // whose source text still matches at the same position.
        issue.original === text.slice(issue.start, issue.end),
    );

    const seen = new Set<string>();
    const issues: Issue[] = [];
    for (const issue of [...keptBase, ...freshIssues]) {
      const identity = issueKey(issue);
      if (!seen.has(identity)) {
        seen.add(identity);
        issues.push(issue);
      }
    }

    const result = freezeResult({ text, issues });
    cache.set(key, { scope, text, result });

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
