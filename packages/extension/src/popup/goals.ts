// Labels for the writing goals (contract Goals type).
import type { Goals } from "../shared/contract";

export type GoalKey = keyof Goals;
export type GoalOption<K extends GoalKey> = { value: Goals[K]; label: string; hint: string };

export const GOAL_OPTIONS: { [K in GoalKey]: GoalOption<K>[] } = {
  audience: [
    { value: "general", label: "General", hint: "Easy for anyone to read" },
    { value: "knowledgeable", label: "Knowledgeable", hint: "Some background, not specialists" },
    { value: "expert", label: "Expert", hint: "Deep knowledge, technical terms are fine" },
  ],
  formality: [
    { value: "informal", label: "Informal", hint: "Relaxed and conversational" },
    { value: "neutral", label: "Neutral", hint: "Restrained, everyday professional" },
    { value: "formal", label: "Formal", hint: "Polished and precise" },
  ],
  domain: [
    { value: "general", label: "General", hint: "Default checks" },
    { value: "academic", label: "Academic", hint: "Strict about rigor and precision" },
    { value: "business", label: "Business", hint: "Clear, direct and professional" },
    { value: "email", label: "Email", hint: "Friendly, scannable messages" },
    { value: "casual", label: "Casual", hint: "Lenient on informal style" },
    { value: "creative", label: "Creative", hint: "Room for expressive language" },
  ],
  intent: [
    { value: "inform", label: "Inform", hint: "Explain facts and ideas" },
    { value: "describe", label: "Describe", hint: "Paint a picture" },
    { value: "convince", label: "Convince", hint: "Persuade the reader" },
    { value: "tell-story", label: "Tell a story", hint: "Narrate events" },
  ],
};

export const GOAL_TITLES: Record<GoalKey, { title: string; blurb: string }> = {
  audience: { title: "Audience", blurb: "Who are you writing for?" },
  formality: { title: "Formality", blurb: "How formal should it sound?" },
  domain: { title: "Domain", blurb: "What kind of writing is it?" },
  intent: { title: "Intent", blurb: "What do you want to achieve?" },
};

export const GOAL_ORDER: GoalKey[] = ["audience", "formality", "domain", "intent"];
