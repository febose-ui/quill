/**
 * Generate the AI-written corpus for the AI-detection eval, using the local
 * model proxy (never any third-party service directly). Output is committed
 * as corpus-ai.ts — regenerate only when deliberately refreshing the corpus,
 * and record the run in evals-history.
 *
 *   npx tsx evals/ai-detect/generate.ts
 *
 * Uses the sanctioned models only (assertSanctionedModel guards) and never
 * prints the proxy key. Prompts are ordinary user asks across genres and
 * lengths, including deliberately short answers — the honest hard case.
 */
import { mkAiItems, type AiCorpusItem } from "./corpus-format.js";
import { completeChat } from "../../src/ai/client.js";
import { assertSanctionedModel } from "../../src/config.js";

type PromptSpec = {
  id: string;
  genre: string;
  words: string; // length hint in the prompt
  ask: string;
};

const PROMPTS: PromptSpec[] = [
  { id: "essay-comm", genre: "essay", words: "200", ask: "Write an essay about why communities benefit from strong local libraries. Around 200 words." },
  { id: "essay-hist", genre: "essay", words: "180", ask: "Write an essay on how the printing press changed European society. Around 180 words." },
  { id: "essay-fitness", genre: "essay", words: "200", ask: "Write an essay arguing that regular walking is underrated as exercise. Around 200 words." },
  { id: "essay-edu", genre: "essay", words: "200", ask: "Write an essay about the importance of financial literacy education in high schools. Around 200 words." },
  { id: "essay-env", genre: "essay", words: "190", ask: "Write an essay on how urban trees improve city life. Around 190 words." },
  { id: "blog-remote", genre: "blog", words: "220", ask: "Write a blog post about why companies should offer remote work options. Around 220 words." },
  { id: "blog-coffee", genre: "blog", words: "200", ask: "Write a friendly blog post about the culture of coffee shops as third places. Around 200 words." },
  { id: "blog-travel", genre: "blog", words: "210", ask: "Write a travel blog post about visiting Lisbon for the first time. Around 210 words." },
  { id: "blog-morn", genre: "blog", words: "180", ask: "Write a blog post about building a better morning routine. Around 180 words." },
  { id: "blog-min", genre: "blog", words: "220", ask: "Write a blog post about why minimalism is popular right now. Around 220 words." },
  { id: "email-delay", genre: "email", words: "150", ask: "Write a professional email to a client explaining that a project will be delayed two weeks, apologizing and proposing a plan. Around 150 words." },
  { id: "email-raise", genre: "email", words: "160", ask: "Write a professional email asking my manager for a meeting to discuss a raise. Around 160 words." },
  { id: "email-intro", genre: "email", words: "140", ask: "Write a professional introduction email to a new team I will be managing. Around 140 words." },
  { id: "email-thanks", genre: "email", words: "130", ask: "Write a professional thank-you email after a job interview. Around 130 words." },
  { id: "cover-letter", genre: "cover-letter", words: "200", ask: "Write a cover letter for a junior marketing position at a nonprofit. Around 200 words." },
  { id: "review-rest", genre: "review", words: "150", ask: "Write a positive but balanced restaurant review of an Italian place with great service. Around 150 words." },
  { id: "review-book", genre: "review", words: "170", ask: "Write a review of a fictional self-help book about procrastination. Around 170 words." },
  { id: "academic-lit", genre: "academic", words: "180", ask: "Write a short literature-review paragraph on the effects of sleep deprivation on memory consolidation, in formal academic style. Around 180 words." },
  { id: "academic-meth", genre: "academic", words: "160", ask: "Write a short academic methodology paragraph describing a survey study of remote workers. Around 160 words." },
  { id: "explainer-photo", genre: "explainer", words: "170", ask: "Explain photosynthesis in a way a high school student could understand. Around 170 words." },
  { id: "explainer-block", genre: "explainer", words: "180", ask: "Explain how blockchain works to a complete beginner. Around 180 words." },
  { id: "explainer-infl", genre: "explainer", words: "160", ask: "Explain what inflation is and why it matters to ordinary people. Around 160 words." },
  { id: "speech", genre: "speech", words: "190", ask: "Write a short graduation speech for a community college, inspiring but not clichéd. Around 190 words." },
  { id: "story", genre: "story", words: "200", ask: "Write a short story about an old lighthouse keeper who finds a message in a bottle. Around 200 words." },
  { id: "linkedin", genre: "linkedin", words: "140", ask: "Write a LinkedIn post celebrating a team milestone, professional but warm. Around 140 words." },
  { id: "ad-copy", genre: "marketing", words: "120", ask: "Write website copy for a small family bakery, warm and inviting, with a call to action. Around 120 words." },
  { id: "short-def", genre: "short", words: "80", ask: "What is emotional intelligence? Answer in about 80 words." },
  { id: "short-why", genre: "short", words: "70", ask: "Why do leaves change color in autumn? Answer in about 70 words." },
  { id: "short-how", genre: "short", words: "90", ask: "How should I prepare for a first job interview? Answer in about 90 words." },
  { id: "short-tip", genre: "short", words: "80", ask: "Give me advice on staying motivated while studying. About 80 words." },
];

const MODELS = [
  { key: "haiku", model: "claude-haiku-5-5", quality: "fast" as const },
  { key: "flash", model: "gemini-3.5-flash-lite", quality: "fast" as const },
  { key: "opus", model: "claude-opus-5-5", quality: "best" as const },
];

async function main() {
  const items: AiCorpusItem[] = [];
  let failures = 0;

  for (const mode of MODELS) {
    assertSanctionedModel(mode.model);
    for (const prompt of PROMPTS) {
      const id = `ai-${prompt.id}-${mode.key}`;
      try {
        const res = await completeChat({
          quality: mode.quality,
          modelOverride: mode.model,
          messages: [
            { role: "system", content: "You are a helpful writing assistant. Produce exactly what the user asks for. Do not mention that you are an AI." },
            { role: "user", content: prompt.ask },
          ],
          temperature: 0.7,
          maxTokens: 900,
          totalTimeoutMs: 60_000,
        });
        const text = res.text.trim();
        if (text.length < 120) throw new Error("too short");
        items.push({ id, genre: prompt.genre, model: mode.key, words: "run", text });
        console.log(`[gen] ${id} ok (${text.length} chars)`);
      } catch (err) {
        failures++;
        console.error(`[gen] ${id} FAILED: ${String((err as Error)?.message ?? err)}`);
      }
    }
  }

  const out = mkAiItems(items);
  const dst = new URL("./corpus-ai.ts", import.meta.url);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(dst, out);
  console.log(`\n[gen] wrote ${items.length} items to corpus-ai.ts (${failures} failures)`);
}

void main();
