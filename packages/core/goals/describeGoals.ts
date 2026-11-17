import type { WritingGoals } from '@quill/core';

const FORMALITY_LABELS: Readonly<Record<WritingGoals['formality'], string>> = {
  casual: 'Casual',
  neutral: 'Neutral',
  formal: 'Formal',
};

const AUDIENCE_LABELS: Readonly<Record<WritingGoals['audience'], string>> = {
  general: 'a general audience',
  business: 'a business audience',
  academic: 'an academic audience',
  technical: 'a technical audience',
};

const DOMAIN_LABELS: Readonly<Record<WritingGoals['domain'], string>> = {
  general: 'general topics',
  academic: 'academic work',
  business: 'business writing',
  creative: 'creative writing',
  technical: 'technical subjects',
};

const INTENT_LABELS: Readonly<Record<WritingGoals['intent'], string>> = {
  inform: 'inform readers',
  persuade: 'persuade readers',
  tellStory: 'tell a story',
  describe: 'describe a subject',
  convince: 'convince readers',
};

const TONE_LABELS: Readonly<Record<WritingGoals['tone'], string>> = {
  general: 'a general tone',
  knowledgeable: 'a knowledgeable tone',
  confident: 'a confident tone',
  friendly: 'a friendly tone',
};

/** Produce a deterministic, human-readable summary of the selected goals. */
export function describeGoals(goals: WritingGoals): string {
  const formality = FORMALITY_LABELS[goals.formality] ?? 'Neutral';
  const audience = AUDIENCE_LABELS[goals.audience] ?? 'a general audience';
  const domain = DOMAIN_LABELS[goals.domain] ?? 'general topics';
  const intent = INTENT_LABELS[goals.intent] ?? 'communicate clearly';
  const tone = TONE_LABELS[goals.tone] ?? 'a general tone';

  const dailyRaw = goals.dailyWordGoal;
  const daily = Number.isFinite(dailyRaw) ? Math.max(0, Math.round(dailyRaw)) : 0;

  return (
    `${formality} writing for ${audience}, working on ${domain}, ` +
    `intending to ${intent}, with ${tone}. Daily word goal: ${daily} words.`
  );
}
