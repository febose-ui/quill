import { DEFAULT_GOALS } from "../types.js";
import type {
  Goals,
  Quality,
  RewriteMode,
  Suggestion,
} from "../types.js";
import { completeChat, streamChatCompletion } from "./client.js";

const MODE_INSTRUCTIONS: Record<RewriteMode, string> = {
  improve:
    "Improve clarity, grammar, flow, and phrasing while preserving the original meaning and voice.",
  shorten:
    "Make the text noticeably more concise and punchy while retaining every key fact and intention.",
  expand:
    "Expand the text with clear supporting detail, smoother transitions, and fuller phrasing while staying faithful to the core message.",
  formal:
    "Rewrite in a polished, formal, professional register suitable for executive, academic, or official communication.",
  casual:
    "Rewrite in a relaxed, natural, conversational tone without slang that obscures meaning.",
  confident:
    "Rewrite with strong, decisive, assertive language. Remove hedging words (like 'just', 'maybe', 'I think', 'sorry') and weak passive constructions.",
  friendly:
    "Rewrite in a warm, approachable, empathetic, and collaborative tone.",
  simplify:
    "Simplify vocabulary and break down complex sentences so any reader can understand it effortlessly.",
  custom:
    "Follow the user's custom instruction accurately while keeping the writing clean and natural.",
};

function formatGoals(goals?: Goals): string {
  const g = { ...DEFAULT_GOALS, ...goals };
  return `Target audience: ${g.audience}; Formality: ${g.formality}; Domain: ${g.domain}; Intent: ${g.intent}.`;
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
    "You are Quill, an expert writing assistant.",
    `Task: ${modeRule}${customLine}`,
    formatGoals(params.goals),
    "Return ONLY the rewritten text itself. Do not include commentary, quotation marks around the output, or markdown code fences unless present in the original.",
  ].join("\n");

  return streamChatCompletion({
    quality: params.quality ?? "fast",
    messages: [
      { role: "system", content: system },
      { role: "user", content: params.text },
    ],
    temperature: params.mode === "expand" || params.mode === "improve" ? 0.35 : 0.25,
    maxTokens: 2400,
    signal: params.signal,
    onDelta: params.onDelta,
  });
}

export async function streamReply(params: {
  context: string;
  intent: string;
  goals?: Goals;
  quality?: Quality;
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<{ model: string; fellBack: boolean }> {
  const system = [
    "You are Quill, an expert writing assistant drafting a reply on the user's behalf.",
    formatGoals(params.goals),
    "Write a natural, ready-to-send reply that fulfills the user's intent and fits the context.",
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

  return streamChatCompletion({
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
    return trimmed.length > 0 ? trimmed : fallbackExplanation;
  } catch {
    return fallbackExplanation;
  }
}
