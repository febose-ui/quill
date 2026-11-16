import { describe, expect, it } from 'vitest';
import type { CheckContext, Issue, Rule } from '@quill/core';
import { createEngine, runRules } from './index';
import { makeContext, makeIssue, makeRule } from './fixtures';

describe('runRules', () => {
  it('returns an empty array when given no rules', () => {
    expect(runRules(makeContext('hello world'), [])).toEqual([]);
  });

  it('runs every rule in a fixture set and collects its issues', () => {
    const context = makeContext('the the cat');
    const repeated = makeIssue(
      4,
      7,
      { ruleId: 'repeated-word', severity: 'warning' },
      context.text,
    );
    const long = makeIssue(
      8,
      11,
      { ruleId: 'long-sentence', severity: 'suggestion' },
      context.text,
    );
    const rules = [makeRule('repeated-word', [repeated]), makeRule('long-sentence', [long])];

    const result = runRules(context, rules);

    expect(result.map((issue) => issue.ruleId)).toEqual(['repeated-word', 'long-sentence']);
  });

  it('resolves overlaps by severity (error > warning > suggestion > info)', () => {
    const context = makeContext('abcdefghij');
    const info = makeIssue(0, 10, { ruleId: 'long-info', severity: 'info' }, context.text);
    const warning = makeIssue(1, 3, { ruleId: 'short-warning', severity: 'warning' }, context.text);
    const suggestion = makeIssue(
      2,
      4,
      { ruleId: 'mid-suggestion', severity: 'suggestion' },
      context.text,
    );
    const error = makeIssue(2, 4, { ruleId: 'mid-error', severity: 'error' }, context.text);

    const result = runRules(context, [
      makeRule('a', [info]),
      makeRule('b', [warning]),
      makeRule('c', [suggestion]),
      makeRule('d', [error]),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]?.ruleId).toBe('mid-error');
  });

  it('prefers the longer match when severities are equal', () => {
    const context = makeContext('abcdefghij');
    const short = makeIssue(2, 4, { ruleId: 'short', severity: 'warning' }, context.text);
    const long = makeIssue(1, 5, { ruleId: 'long', severity: 'warning' }, context.text);

    const result = runRules(context, [makeRule('a', [short]), makeRule('b', [long])]);

    expect(result).toHaveLength(1);
    expect(result[0]?.ruleId).toBe('long');
  });

  it('does not treat touching ranges as overlapping', () => {
    const context = makeContext('abcdef');
    const left = makeIssue(0, 3, { ruleId: 'left' }, context.text);
    const right = makeIssue(3, 6, { ruleId: 'right' }, context.text);

    const result = runRules(context, [makeRule('a', [left]), makeRule('b', [right])]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['left', 'right']);
  });

  it('removes duplicate issues', () => {
    const context = makeContext('hello world');
    const duplicate = makeIssue(0, 5, { ruleId: 'x', severity: 'error' }, context.text);
    const other = makeIssue(6, 11, { ruleId: 'y' }, context.text);

    const result = runRules(context, [
      makeRule('a', [duplicate, duplicate]),
      makeRule('b', [duplicate, other]),
    ]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['x', 'y']);
  });

  it('sorts issues by start regardless of rule order', () => {
    const context = makeContext('one two three four');
    const one = makeIssue(0, 3, { ruleId: 'one' }, context.text);
    const two = makeIssue(4, 7, { ruleId: 'two' }, context.text);
    const three = makeIssue(8, 13, { ruleId: 'three' }, context.text);
    const four = makeIssue(14, 18, { ruleId: 'four' }, context.text);

    const result = runRules(context, [
      makeRule('four-rule', [four]),
      makeRule('two-rule', [two]),
      makeRule('three-rule', [three]),
      makeRule('one-rule', [one]),
    ]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['one', 'two', 'three', 'four']);
    expect(result.map((issue) => issue.start)).toEqual([0, 4, 8, 14]);
  });

  it('is deterministic when the rule order changes', () => {
    const context = makeContext('abcdefghij');
    const a = makeIssue(0, 3, { ruleId: 'a', severity: 'error' }, context.text);
    const b = makeIssue(5, 8, { ruleId: 'b', severity: 'warning' }, context.text);
    const c = makeIssue(2, 6, { ruleId: 'c', severity: 'info' }, context.text);
    const rules = [makeRule('a', [a]), makeRule('b', [b]), makeRule('c', [c])];

    const forward = runRules(context, rules);
    const backward = runRules(context, [...rules].reverse());

    expect(forward.map((issue) => issue.ruleId)).toEqual(['a', 'b']);
    expect(backward).toEqual(forward);
  });

  it('passes the exact context to each rule and does not mutate inputs', () => {
    const context = makeContext('the the');
    const seen: CheckContext[] = [];
    const source = makeIssue(0, 3, {}, context.text);
    const rule: Rule = {
      ...makeRule('r', [source]),
      check: (ctx: CheckContext): Issue[] => {
        seen.push(ctx);
        return [makeIssue(0, 3, {}, ctx.text)];
      },
    };
    const rules = [rule];

    const result = runRules(context, rules);

    expect(seen).toEqual([context]);
    expect(seen[0]).toBe(context);
    expect(context.text).toBe('the the');
    expect(rules).toHaveLength(1);
    expect(source).toEqual(makeIssue(0, 3, {}, 'the the'));
    expect(result[0]?.original).toBe('the');
  });

  it('ignores rules that throw instead of returning issues', () => {
    const context = makeContext('hello');
    const throwing: Rule = {
      ...makeRule('bad', []),
      check: (): Issue[] => {
        throw new Error('unexpected failure');
      },
    };

    const result = runRules(context, [
      throwing,
      makeRule('good', [makeIssue(0, 5, {}, context.text)]),
    ]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['test-rule']);
  });

  it('drops issues with malformed offsets or a mismatched original', () => {
    // Regression for BUGS-core-algorithms 9: injected malformed issues must not
    // reach the overlay. The engine drops them instead of throwing.
    const context = makeContext('abcdefghij');
    const valid = makeIssue(0, 3, { ruleId: 'valid' }, context.text);
    const malformed = [
      makeIssue(-5, 3, { ruleId: 'negative-start', original: 'x' }, context.text),
      makeIssue(0, context.text.length + 10, { ruleId: 'past-end', original: 'x' }, context.text),
      makeIssue(2, 2, { ruleId: 'empty-range', original: '' }, context.text),
      makeIssue(5, 3, { ruleId: 'reversed-range', original: 'x' }, context.text),
      makeIssue(0, 3, { ruleId: 'bad-original', original: 'zzz' }, context.text),
      makeIssue(0.5, 3, { ruleId: 'fractional-start', original: 'x' }, context.text),
    ];

    const result = runRules(context, [makeRule('mixed', [...malformed, valid])]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['valid']);
  });
});

describe('createEngine', () => {
  it('check returns a CheckResult carrying the text and the resolved issues', () => {
    const context = makeContext('the the');
    const engine = createEngine([makeRule('r', [makeIssue(0, 3, {}, context.text)])]);

    const result = engine.check(context);

    expect(result.text).toBe('the the');
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.original).toBe('the');
  });

  it('snapshots the rule list so later caller mutations are ignored', () => {
    const context = makeContext('hello');
    const rules = [makeRule('r', [makeIssue(0, 5, {}, context.text)])];
    const engine = createEngine(rules);

    rules.length = 0;

    expect(engine.check(context).issues).toHaveLength(1);
  });

  it('produces the same result on repeated checks', () => {
    const context = makeContext('abcdef');
    const engine = createEngine([
      makeRule('a', [makeIssue(0, 3, { severity: 'error' }, context.text)]),
      makeRule('b', [makeIssue(3, 6, { severity: 'info' }, context.text)]),
    ]);

    expect(engine.check(context)).toEqual(engine.check(context));
  });
});
