/**
 * Performance smoke test for the offline, rule-based checking pipeline.
 *
 * Deliberately imports only the modules that are already merged into the repo:
 * the cached checker, the grammar engine and the facade. It does NOT import the
 * spell, readability or grammar/rules packages, which are still being written.
 *
 * The goals are stability rather than micro-benchmarking: a ~200 KB document
 * must be handled quickly under a generous budget, repeated text must come from
 * the cache, timers must be releasable, and a simple fixture rule must run
 * without throwing. Everything is deterministic (fixed text, capped results).
 */
import { describe, expect, it, vi } from 'vitest';
import type { CheckContext, CheckResult, Issue, Rule } from '@quill/core';
import { createChecker } from '@quill/core/cache';
import { createEngine, runRules } from '@quill/core/grammar/engine';
import { createQuillCheck } from '@quill/core/facade';

const TARGET_BYTES = 200 * 1024;
const SENTENCE = 'The quick brown fox jumps over the lazy dog. ';
const FIXTURE_WORD = 'fox';
const MAX_FIXTURE_ISSUES = 64;
const GENEROUS_BUDGET_MS = 5_000;

/** Build a deterministic, ASCII-only document of roughly `targetBytes` bytes. */
function makeLargeText(targetBytes: number): string {
  let text = '';
  while (text.length < targetBytes) {
    text += SENTENCE;
  }
  return text;
}

const LARGE_TEXT = makeLargeText(TARGET_BYTES);

/** A minimal, inert personal dictionary for a CheckContext. */
function makeContext(text: string): CheckContext {
  return {
    text,
    locale: 'en-GB',
    personalDictionary: {
      has: () => false,
      add: () => undefined,
      remove: () => undefined,
      words: () => [],
    },
  };
}

/**
 * Cheap, deterministic fixture check: find a fixed word and emit at most
 * MAX_FIXTURE_ISSUES issues. Using indexOf with an advancing offset keeps the
 * scan linear and avoids unbounded result arrays.
 */
function findFixtureIssues(text: string): Issue[] {
  const issues: Issue[] = [];
  let from = 0;
  while (issues.length < MAX_FIXTURE_ISSUES) {
    const at = text.indexOf(FIXTURE_WORD, from);
    if (at === -1) break;
    const end = at + FIXTURE_WORD.length;
    issues.push({
      ruleId: 'perf-fixture-word',
      category: 'style',
      severity: 'info',
      title: 'Fixture word',
      message: `Found "${FIXTURE_WORD}".`,
      start: at,
      end,
      original: text.slice(at, end),
      replacements: [],
    });
    from = end;
  }
  return issues;
}

/** A simple fixture Rule for the grammar engine. */
function makeFixtureRule(): Rule {
  return {
    id: 'perf-fixture-word',
    category: 'style',
    severity: 'info',
    title: 'Fixture word',
    description: 'Finds a fixed word for the performance smoke test.',
    check: (context) => findFixtureIssues(context.text),
  };
}

describe('large-document performance smoke', () => {
  it('flushes a ~200 KB document well under a generous 5 second budget', () => {
    const checker = createChecker((text) => findFixtureIssues(text));

    const startedAt = performance.now();
    const result = checker.flush(LARGE_TEXT);
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeLessThan(GENEROUS_BUDGET_MS);
    expect(result.text).toBe(LARGE_TEXT);
    expect(result.issues).toHaveLength(MAX_FIXTURE_ISSUES);
  });

  it('serves repeated identical text from the cache without re-running the check', () => {
    const check = vi.fn((text: string) => findFixtureIssues(text));
    const checker = createChecker(check);

    const first = checker.flush(LARGE_TEXT);
    const second = checker.flush(LARGE_TEXT);
    const third = checker.flush(LARGE_TEXT);

    expect(check).toHaveBeenCalledTimes(1);
    // A cache hit returns the very same result object created by the first flush.
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(second.issues).toEqual(first.issues);
  });

  it('clear() cancels a pending debounced timer with real timers restored afterwards', () => {
    vi.useFakeTimers();
    try {
      const check = vi.fn(() => []);
      const checker = createChecker(check);
      const onResult = vi.fn();

      checker.request(LARGE_TEXT, onResult);
      expect(vi.getTimerCount()).toBe(1);

      checker.clear();
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(GENEROUS_BUDGET_MS * 2);
      expect(onResult).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('processes the document with a simple fixture rule without throwing', () => {
    const engine = createEngine([makeFixtureRule()]);
    const context = makeContext(LARGE_TEXT);

    let result: CheckResult | undefined;
    expect(() => {
      result = engine.check(context);
    }).not.toThrow();

    expect(result).toBeDefined();
    if (result === undefined) throw new Error('engine.check returned no result');
    expect(result.text).toBe(LARGE_TEXT);
    expect(result.issues).toHaveLength(MAX_FIXTURE_ISSUES);
    for (const issue of result.issues) {
      expect(issue.original).toBe(LARGE_TEXT.slice(issue.start, issue.end));
    }

    // runRules, the engine's stateless counterpart, agrees with the engine.
    expect(runRules(context, [makeFixtureRule()])).toHaveLength(MAX_FIXTURE_ISSUES);
  });

  it('runs the full facade path (facade -> grammar engine -> cache) on the document', () => {
    const checker = createQuillCheck({
      grammar: (context) => runRules(context, [makeFixtureRule()]),
    });

    const startedAt = performance.now();
    const result = checker.flush(LARGE_TEXT);
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeLessThan(GENEROUS_BUDGET_MS);
    expect(result.text).toBe(LARGE_TEXT);
    expect(result.issues).toHaveLength(MAX_FIXTURE_ISSUES);
  });
});
