/**
 * Long noun-cluster rules. Without a POS tagger these use a curated list of
 * words that commonly appear as stacked modifiers in business and academic
 * prose; everything is evaluated locally and deterministically.
 */

import type { Issue, Rule } from '@quill/core';
import { defineRule, makeIssue, scanAsIssues, wordsWithOffsets } from './util';

const CATEGORY = 'style' as const;

const CLUSTER_NOUNS: ReadonlySet<string> = new Set([
  'analysis',
  'analyses',
  'application',
  'applications',
  'approach',
  'approaches',
  'area',
  'areas',
  'assessment',
  'assistance',
  'audit',
  'audits',
  'benefit',
  'benefits',
  'business',
  'campaign',
  'capacity',
  'case',
  'cases',
  'change',
  'changes',
  'client',
  'clients',
  'community',
  'company',
  'companies',
  'component',
  'components',
  'concept',
  'concern',
  'concerns',
  'condition',
  'conditions',
  'conference',
  'configuration',
  'constraint',
  'constraints',
  'consultant',
  'consultants',
  'contact',
  'contacts',
  'context',
  'contract',
  'contracts',
  'control',
  'controls',
  'cost',
  'costs',
  'customer',
  'customers',
  'data',
  'decision',
  'decisions',
  'demand',
  'design',
  'designs',
  'detail',
  'details',
  'development',
  'director',
  'directors',
  'document',
  'documents',
  'effort',
  'efforts',
  'employee',
  'employees',
  'environment',
  'environments',
  'equipment',
  'evaluation',
  'evidence',
  'experience',
  'experiences',
  'feature',
  'features',
  'feedback',
  'field',
  'fields',
  'file',
  'files',
  'framework',
  'function',
  'functions',
  'goal',
  'goals',
  'group',
  'groups',
  'guidance',
  'guideline',
  'guidelines',
  'implementation',
  'improvement',
  'improvements',
  'indicator',
  'indicators',
  'industry',
  'information',
  'initiative',
  'initiatives',
  'input',
  'inputs',
  'issue',
  'issues',
  'item',
  'items',
  'level',
  'levels',
  'management',
  'manager',
  'managers',
  'market',
  'markets',
  'material',
  'materials',
  'method',
  'methods',
  'model',
  'models',
  'network',
  'networks',
  'objective',
  'objectives',
  'opportunity',
  'opportunities',
  'option',
  'options',
  'output',
  'outputs',
  'partner',
  'partners',
  'performance',
  'personnel',
  'plan',
  'plans',
  'platform',
  'platforms',
  'policy',
  'policies',
  'practice',
  'practices',
  'process',
  'processes',
  'product',
  'products',
  'program',
  'programs',
  'programme',
  'programmes',
  'project',
  'projects',
  'quality',
  'question',
  'questions',
  'report',
  'reports',
  'requirement',
  'requirements',
  'research',
  'resource',
  'resources',
  'response',
  'responses',
  'result',
  'results',
  'review',
  'reviews',
  'risk',
  'risks',
  'role',
  'roles',
  'rule',
  'rules',
  'scheme',
  'schemes',
  'service',
  'services',
  'solution',
  'solutions',
  'staff',
  'standard',
  'standards',
  'statement',
  'statements',
  'status',
  'strategy',
  'strategies',
  'structure',
  'structures',
  'study',
  'studies',
  'subject',
  'subjects',
  'support',
  'system',
  'systems',
  'target',
  'targets',
  'task',
  'tasks',
  'team',
  'teams',
  'technology',
  'technologies',
  'term',
  'terms',
  'tool',
  'tools',
  'training',
  'trend',
  'trends',
  'type',
  'types',
  'unit',
  'units',
  'user',
  'users',
  'value',
  'values',
  'variable',
  'variables',
  'version',
  'versions',
  'view',
  'views',
  'vision',
  'work',
  'worker',
  'workers',
  'workflow',
  'workflows',
]);

function isClusterNoun(word: string): boolean {
  return CLUSTER_NOUNS.has(word.toLowerCase());
}

/** Four or more consecutive nouns used as modifiers of the final noun. */
const MIN_CLUSTER_NOUNS = 4;

export const nounClusterRule: Rule = defineRule(
  'noun-cluster',
  CATEGORY,
  'suggestion',
  'Noun cluster',
  'Flags long strings of nouns used as modifiers, which are hard to parse.',
  (context) => {
    const words = wordsWithOffsets(context.text);
    const issues: Issue[] = [];
    let i = 0;

    while (i < words.length) {
      const first = words[i];
      if (first === undefined || !isClusterNoun(first.word)) {
        i += 1;
        continue;
      }

      let j = i + 1;
      while (j < words.length) {
        const next = words[j];
        if (next === undefined || !isClusterNoun(next.word)) {
          break;
        }
        j += 1;
      }

      const last = words[j - 1];
      if (j - i >= MIN_CLUSTER_NOUNS && first !== undefined && last !== undefined) {
        issues.push(
          makeIssue(
            'noun-cluster',
            CATEGORY,
            'suggestion',
            'Noun cluster',
            `This ${j - i}-word noun cluster is hard to read; consider breaking it up or using a verb.`,
            first.start,
            last.end,
            context.text,
          ),
        );
      }
      i = j;
    }

    return issues.sort((a, b) => a.start - b.start || a.end - b.end);
  },
);

/** Two or more nested "of the ..." phrases in a row. */
const OF_CHAIN_PATTERN = /\b[A-Za-z]{3,}(?:\s+of\s+(?:the\s+|a\s+|an\s+)?[A-Za-z]{3,}){2,}\b/gi;

export const nounOfChainRule: Rule = defineRule(
  'noun-of-chain',
  CATEGORY,
  'suggestion',
  'Nested "of" chain',
  'Flags stacked "of the ... of the ..." noun chains; prefer a direct verb or noun.',
  (context) =>
    scanAsIssues(context.text, OF_CHAIN_PATTERN, (match, text) => {
      const start = match.index ?? 0;
      return makeIssue(
        'noun-of-chain',
        CATEGORY,
        'suggestion',
        'Nested "of" chain',
        'This chain of "of" phrases is hard to follow; consider a more direct construction.',
        start,
        start + match[0].length,
        text,
      );
    }),
);

export const nounClusterRules: Rule[] = [nounClusterRule, nounOfChainRule];
