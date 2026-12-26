import { DEFAULT_GOALS } from "../types.js";
import type {
  Goals,
  Quality,
  RewriteMode,
  Suggestion,
} from "../types.js";
import { completeChat, streamChatCompletion, streamChatCompletionFirstWins } from "./client.js";

const MODE_INSTRUCTIONS: Record<RewriteMode, string> = {
  improve:
    "Polish clarity, grammar, flow, and word choice while keeping the author's meaning, tone, and structure intact.",
  shorten:
    "Make the text 30-45% shorter and punchier while keeping every key fact, name, number, and call to action.",
  expand:
    "Elaborate naturally with helpful supporting detail and smooth transitions while staying faithful to the original point.",
  summarize:
    "Produce a much shorter summary that keeps the key facts, decisions and names. Keep the author's voice; write flowing prose or short bullets only if the original is a list. Never invent details.",
  humanize:
    "Rewrite so it reads like a real person wrote it: vary sentence lengths dramatically (mix fragments with longer sentences), use contractions naturally, add concrete specifics and a human voice, cut stock phrases like 'delve', 'pivotal', 'in today's world', 'not just about', em-dash overuse, and tidy three-part cadences. Keep every fact, name and number exactly.",
  academic:
    "Rewrite in a rigorous scholarly register suitable for an academic essay or paper: precise, discipline-appropriate vocabulary; full formal sentences with no contractions, colloquialisms or chatty phrasing; an objective, measured stance with claims qualified exactly as the evidence warrants ('suggests', 'is consistent with' — never overclaiming); clear logical flow between sentences without mechanical connectives; and disciplined first person only where it is standard ('I argue', 'we examine'). Keep every fact, name, number and citation exactly as given, and never invent sources or details.",
  formal:
    "Rewrite in a polished, formal register suitable for executive, academic, or official communication.",
  casual:
    "Rewrite in a natural, conversational, relaxed tone that sounds human and effortless.",
  confident:
    "Rewrite with strong, decisive, active-voice phrasing. Remove hedging ('just', 'maybe', 'I think', 'sorry') and tentative qualifiers.",
  friendly:
    "Rewrite in a warm, approachable, helpful tone without sounding overly cheesy or informal.",
  simplify:
    "Simplify vocabulary and break long sentences into crisp, easy-to-scan statements (around 6th-8th grade readability).",
  custom:
    "Follow the user's custom instruction accurately while keeping the writing clean and natural.",
};

function formatGoals(goals?: Goals): string {
  const g = { ...DEFAULT_GOALS, ...goals };
  return `Target audience: ${g.audience}; Formality: ${g.formality}; Domain: ${g.domain}; Intent: ${g.intent}.`;
}

function assertComplete<T extends { truncated: boolean }>(result: T): T {
  if (result.truncated) {
    throw new Error("The text is too long to finish in one go. Try a shorter passage.");
  }
  return result;
}

export async function streamRewrite(params: {
  text: string;
  mode: RewriteMode;
  instruction?: string;
  goals?: Goals;
  quality?: Quality;
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<{ model: string; fellBack: boolean }> {
  const modeRule = MODE_INSTRUCTIONS[params.mode];
  const customLine =
    params.mode === "custom" && params.instruction?.trim()
      ? `\nCustom instruction: ${params.instruction.trim()}`
      : params.instruction?.trim()
        ? `\nAdditional instruction: ${params.instruction.trim()}`
        : "";

  const system = [
    "You are Quill, an expert writing editor.",
    `Task: ${modeRule}${customLine}`,
    formatGoals(params.goals),
    "Preserve original paragraph breaks, bullet points, URLs, @mentions, and emojis when appropriate.",
    "Return ONLY the rewritten text—never add preamble (like 'Here is...'), surrounding quotation marks, or markdown code fences unless present in the original.",
  ].join("\n");

  const quality = params.quality ?? "fast";
  const common = {
    messages: [
      { role: "system" as const, content: system },
      { role: "user" as const, content: params.text },
    ],
    temperature: params.mode === "expand" || params.mode === "improve" ? 0.35 : 0.25,
    // About four characters a token, with room for "expand" to double the text.
    maxTokens: Math.min(16_000, Math.max(2400, Math.ceil(params.text.length / 2))),
    signal: params.signal,
    onDelta: params.onDelta,
  };
  // Interactive fast rewrites: whichever of the primary (Haiku 5.5) or the
  // existing fast fallback produces the first content token wins. best/think
  // keep their normal model routing and budgets.
  return assertComplete(
    quality === "fast"
      ? await streamChatCompletionFirstWins({ quality, ...common })
      : await streamChatCompletion({ quality, ...common }),
  );
}

export async function streamReply(params: {
  context: string;
  intent: string;
  /** Additive: the writing-voice instruction, applied to drafted replies. */
  instruction?: string;
  goals?: Goals;
  quality?: Quality;
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<{ model: string; fellBack: boolean }> {
  const voiceLine = params.instruction?.trim()
    ? `\nAdditional instruction: ${params.instruction.trim()}`
    : "";
  const system = [
    "You are Quill, an expert writing assistant drafting a reply on the user's behalf.",
    formatGoals(params.goals),
    "Write a natural, ready-to-send reply that fulfills the user's intent and fits the context." + voiceLine,
    "Return ONLY the reply text itself—no preamble, no explanations, and no surrounding quotes.",
  ].join("\n");

  const user = [
    "Message/context being replied to:",
    "---",
    params.context,
    "---",
    "",
    `User's intent for the reply: ${params.intent}`,
  ].join("\n");

  const result = await streamChatCompletion({
    quality: params.quality ?? "fast",
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.35,
    maxTokens: 1600,
    signal: params.signal,
    onDelta: params.onDelta,
  });
  return assertComplete(result);
}

export async function generateExplanation(params: {
  text: string;
  suggestion: Suggestion;
  signal?: AbortSignal;
}): Promise<string> {
  const { text, suggestion } = params;
  const fallbackExplanation =
    suggestion.explanation && suggestion.explanation.trim().length > 0
      ? suggestion.explanation.trim()
      : suggestion.replacements.length > 0
        ? `${suggestion.message} Replacing "${suggestion.original}" with "${suggestion.replacements[0]}" improves ${suggestion.category}.`
        : suggestion.message;

  const snippetStart = Math.max(0, suggestion.start - 120);
  const snippetEnd = Math.min(text.length, suggestion.end + 120);
  const excerpt = text.slice(snippetStart, snippetEnd);

  try {
    const res = await completeChat({
      quality: "fast",
      messages: [
        {
          role: "system",
          content:
            "You are Quill, a concise writing coach. Explain in 2-3 clear sentences why the flagged span should be revised and how the suggestion helps in this exact context. Plain text only, no bullet lists.",
        },
        {
          role: "user",
          content: [
            `Excerpt: "${excerpt}"`,
            `Flagged text: "${suggestion.original}"`,
            `Category: ${suggestion.category}`,
            `Issue: ${suggestion.title} — ${suggestion.message}`,
            `Suggested replacements: ${suggestion.replacements.join(", ") || "(warning only)"}`,
          ].join("\n"),
        },
      ],
      temperature: 0.2,
      maxTokens: 250,
      totalTimeoutMs: 4000,
      signal: params.signal,
    });

    const trimmed = res.text.trim();
    return trimmed.length > 0 && !res.truncated ? trimmed : fallbackExplanation;
  } catch {
    return fallbackExplanation;
  }
}
