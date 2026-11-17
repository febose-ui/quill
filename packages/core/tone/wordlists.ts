/**
 * Local, hand-curated lexicons used by the deterministic tone heuristic.
 *
 * Everything here is static data checked into the repo. No model, network or
 * runtime lookup is involved. Terms may be single words or short phrases;
 * phrases are matched with flexible whitespace and score higher than a single
 * word because they are a stronger signal.
 */

/** A tone that can be detected directly from lexical / punctuation evidence. */
export type EvidencedTone = 'formal' | 'friendly' | 'confident' | 'hesitant';

/** All lexicon terms for one tone (a mix of single words and phrases). */
export type ToneLexicon = Readonly<Record<EvidencedTone, readonly string[]>>;

export const TONE_LEXICONS: ToneLexicon = {
  formal: [
    // Single words: formal connectives, adverbs and register markers.
    'therefore',
    'furthermore',
    'moreover',
    'consequently',
    'nevertheless',
    'nonetheless',
    'whereas',
    'accordingly',
    'thus',
    'hence',
    'subsequently',
    'notwithstanding',
    'aforementioned',
    'pursuant',
    'hereby',
    'herein',
    'thereof',
    'respectively',
    'namely',
    'approximately',
    'sincerely',
    'respectfully',
    'requisite',
    // Phrases.
    'in conclusion',
    'with kind regards',
    'yours sincerely',
    'yours faithfully',
    'dear sir or madam',
    'in accordance with',
    'for the avoidance of doubt',
    'in the event that',
    'due to the fact',
  ],

  friendly: [
    // Single words.
    'thanks',
    'please',
    'happy',
    'glad',
    'awesome',
    'great',
    'wonderful',
    'cheers',
    'friend',
    'excited',
    'appreciate',
    'lovely',
    'delighted',
    'fantastic',
    'amazing',
    'brilliant',
    'hello',
    'hey',
    'hi',
    'welcome',
    'enjoy',
    // Phrases.
    'thank you',
    'thanks so much',
    'hope you are well',
    "hope you're well",
    'hope all is well',
    'nice to meet you',
    'have a great day',
    'looking forward',
    'feel free',
    'no worries',
  ],

  confident: [
    // Single words.
    'definitely',
    'certainly',
    'undoubtedly',
    'clearly',
    'obviously',
    'absolutely',
    'guarantee',
    'committed',
    'determined',
    'confident',
    'ensure',
    'must',
    'prove',
    'proven',
    'decisive',
    'sure',
    // Phrases.
    'without doubt',
    'no doubt',
    'i am confident',
    'i am certain',
    'rest assured',
    'i assure you',
    'count on us',
    'for sure',
  ],

  hesitant: [
    // Single words.
    'maybe',
    'perhaps',
    'possibly',
    'probably',
    'might',
    'could',
    'somewhat',
    'tentative',
    'unclear',
    'uncertain',
    'unsure',
    'seems',
    'appears',
    'likely',
    'guess',
    'think',
    'believe',
    'wonder',
    'afraid',
    // Phrases.
    'i think',
    'i guess',
    'i believe',
    'not sure',
    "i'm not sure",
    'i am not sure',
    'sort of',
    'kind of',
    'a bit',
    'if possible',
    'could be',
    'i wonder',
    'not certain',
    'up to you',
  ],
};

/** Stable tie-break order used when two tones have equal evidence scores. */
export const TONE_PRIORITY: readonly EvidencedTone[] = [
  'confident',
  'friendly',
  'formal',
  'hesitant',
];
