import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CheckContext, Issue, PersonalDictionary, Rule } from '@quill/core';
import { describe, expect, it } from 'vitest';
import { analyzeReadability } from '@quill/core/readability';
import { checkText, createEngineChecker, disposeEngine, runEngineCheck } from './index';

function makeDictionary(...words: string[]): PersonalDictionary {
  const set = new Set(words);
  return {
    has: (word) => set.has(word),
    add: (word) => {
      set.add(word);
    },
    remove: (word) => {
      set.delete(word);
    },
    words: () => [...set],
  };
}

const EMPTY = () => makeDictionary();

function spellingIssues(issues: Issue[]): Issue[] {
  return issues.filter((issue) => issue.ruleId === 'spelling');
}

describe('real offline engine', () => {
  it('flags a real misspelling through the spell module', () => {
    const text = 'I recieve teh letter.';
    const found = spellingIssues(checkText(text, 'en-GB', EMPTY()));
    expect(found.map((issue) => issue.original)).toEqual(
      expect.arrayContaining(['recieve', 'teh']),
    );
    expect(found.every((issue) => issue.replacements.length > 0)).toBe(true);
  });

  it('flags a repeated word through the grammar rule engine', () => {
    const issues = checkText('This is is a test.', 'en-GB', EMPTY());
    const repeated = issues.filter((issue) => issue.ruleId === 'repeated-word');
    expect(repeated).toHaveLength(1);
    expect(repeated[0]?.original).toBe('is is');
    expect(repeated[0]?.category).toBe('grammar');
  });

  it('flags a long, hard-to-read sentence through readability', () => {
    const text =
      'The promulgation of extraordinarily complicated administrative regulations ' +
      'invariably necessitates considerable deliberation among numerous governmental ' +
      'representatives before any substantive modification can be meaningfully ' +
      'implemented throughout the entire organization.';
    // Prove the sentence really is hard by the readability module's own rules.
    const readability = analyzeReadability(text);
    expect(readability.issues.some((issue) => issue.ruleId === 'difficult-sentence')).toBe(true);

    const issues = checkText(text, 'en-US', EMPTY());
    const difficult = issues.filter((issue) => issue.ruleId === 'difficult-sentence');
    expect(difficult).toHaveLength(1);
    expect(difficult[0]?.category).toBe('readability');
    expect(difficult[0]?.original).toBe(text.slice(difficult[0]!.start, difficult[0]!.end));
  });

  it('skips words from the personal dictionary', () => {
    const withWord = checkText('I recieve the letter.', 'en-GB', makeDictionary('recieve'));
    expect(spellingIssues(withWord).map((issue) => issue.original)).not.toContain('recieve');

    // Without the word it is flagged again (proves the skip is dictionary-driven).
    const without = spellingIssues(checkText('I recieve the letter.', 'en-GB', EMPTY()));
    expect(without.map((issue) => issue.original)).toContain('recieve');
  });

  it('honours the en-GB vs en-US locale difference', () => {
    expect(spellingIssues(checkText('colour', 'en-GB', EMPTY()))).toEqual([]);
    expect(spellingIssues(checkText('colour', 'en-US', EMPTY())).map((i) => i.original)).toContain(
      'colour',
    );
    expect(spellingIssues(checkText('color', 'en-US', EMPTY()))).toEqual([]);
  });

  it('always returns sorted issues with valid absolute offsets', () => {
    const samples: Array<[string, 'en-GB' | 'en-US']> = [
      ['I recieve teh parcel. This is is a test.', 'en-GB'],
      ['The colour was centralized. It is is fine.', 'en-US'],
      ['A perfectly ordinary sentence.', 'en-GB'],
      ['', 'en-US'],
    ];
    for (const [text, locale] of samples) {
      const issues = checkText(text, locale, EMPTY());
      for (const issue of issues) {
        expect(issue.original).toBe(text.slice(issue.start, issue.end));
        expect(issue.start).toBeGreaterThanOrEqual(0);
        expect(issue.end).toBeLessThanOrEqual(text.length);
        expect(issue.start).toBeLessThanOrEqual(issue.end);
      }
      const starts = issues.map((issue) => issue.start);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
    }
  });

  it('runs from a real CheckContext and via the Checker factory', () => {
    const contextIssues = runEngineCheck({
      text: 'This is is a test.',
      locale: 'en-GB',
      personalDictionary: EMPTY(),
    });
    expect(contextIssues.some((issue) => issue.ruleId === 'repeated-word')).toBe(true);

    const checker = createEngineChecker('en-GB', EMPTY());
    expect(
      checker.flush('This is is a test.').issues.some((i) => i.ruleId === 'repeated-word'),
    ).toBe(true);
    expect(typeof checker.request).toBe('function');
    expect(() => checker.clear()).not.toThrow();
    expect(() => disposeEngine()).not.toThrow();
  });

  it('forwards CheckContext.options to injected rules', () => {
    let seen: CheckContext | undefined;
    const rule: Rule = {
      id: 'option-spy',
      category: 'grammar',
      severity: 'info',
      title: 'Option spy',
      description: 'Records the context it was given.',
      check: (ctx) => {
        seen = ctx;
        return [];
      },
    };
    const options = { checkGrammar: false, checkStyle: true };

    runEngineCheck(
      { text: 'hello world', locale: 'en-GB', personalDictionary: EMPTY(), options },
      { rules: [rule] },
    );

    expect(seen?.options).toBe(options);
    expect(seen?.options).toEqual({ checkGrammar: false, checkStyle: true });
  });

  it('honours the spelling, grammar and style switches', () => {
    const text =
      'I recieve this is is a test. The promulgation of extraordinarily complicated administrative ' +
      'regulations invariably necessitates considerable deliberation among numerous governmental ' +
      'representatives before any substantive modification can be meaningfully implemented ' +
      'throughout the entire organization.';
    const rulesWith = (options: CheckContext['options']) =>
      runEngineCheck({ text, locale: 'en-GB', personalDictionary: EMPTY(), options }).map(
        (issue) => issue.ruleId,
      );

    const all = ['spelling', 'repeated-word', 'difficult-sentence'];
    expect(rulesWith({})).toEqual(expect.arrayContaining(all));
    for (const [option, ruleId] of [
      ['checkSpelling', 'spelling'],
      ['checkGrammar', 'repeated-word'],
      ['checkStyle', 'difficult-sentence'],
    ] as const) {
      const found = rulesWith({ [option]: false });
      expect(found).not.toContain(ruleId);
      expect(found).toEqual(expect.arrayContaining(all.filter((id) => id !== ruleId)));
    }
  });

  it('ships no network or model code in the real engine or checker seam', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const files = [
      path.join(here, 'index.ts'),
      path.resolve(here, '../../../apps/extension/background/checker.ts'),
    ];
    const forbidden = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /\baxios\b/,
      /ollama/i,
      /languagetool/i,
      /openai/i,
      /anthropic/i,
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(pattern.test(source), `${file} must not contain ${pattern}`).toBe(false);
      }
    }
  });
});
