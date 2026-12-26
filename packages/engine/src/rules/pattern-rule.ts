/**
 * The shape of one deterministic rule. No imports: the offline checker
 * (packages/core) shares usage-rules.ts and must not pull in the engine.
 */
export type RuleContext = {
  text: string;
  goals?: { formality?: string; domain?: string; intent?: string };
};

/** Capture groups. A rule only reads the groups its own pattern has. */
type Groups = [string, string, string, string, string, string];

export type PatternRule = {
  id: string;
  pattern: RegExp;
  category: "correctness" | "clarity" | "engagement" | "delivery";
  title: string;
  message: string | ((match: string) => string);
  /** More than the message says; left out when the message is the whole lesson. */
  explanation?: string;
  replacements: (match: string, groups: Groups) => string[];
  when?: (ctx: RuleContext) => boolean;
};
