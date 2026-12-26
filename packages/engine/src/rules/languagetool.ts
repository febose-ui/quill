import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Agent, fetch as undiciFetch } from "undici";
import { resolveJavaBinary, SERVER_CONFIG } from "../config.js";
import { mergeAndRankSuggestions } from "../engine/merge.js";
import type { Category, Goals, LanguageOption, Suggestion } from "../types.js";
import { sha256, suggestionId } from "../utils/hash.js";
import {
  IncrementalTracker,
  hashParagraph,
  type ParagraphDiff,
} from "../utils/incremental-check.js";
import { HealthGate, LruCache } from "../utils/perf-cache.js";
import { buildLtRequests } from "../utils/lt-chunk.js";
import {
  isInDictionary,
  splitParagraphs,
  type TextParagraph,
} from "../utils/text.js";
import { drainChildStdout } from "../utils/process-output.js";
import { runStyleRules } from "./style-rules.js";
import { findProtectedSpans, intersectsProtected } from "../utils/protected-spans.js";

const DISABLED_RULES = [
  "EN_QUOTES",
  "DASH_RULE",
  "ELLIPSIS",
  "WORD_CONTAINS_UNDERSCORE",
  "MULTIPLICATION_SIGN",
  "ARROWS",
  "PLUS_MINUS",
  "COPYRIGHT",
  "TRADEMARK",
  "UNLIKELY_OPENING_PUNCTUATION",
  "OXFORD_SPELLING_Z_NOT_S",
  // "Apples, pears and grapes" is correct; the serial comma is house style.
  "SERIAL_COMMA_ON",
  "SERIAL_COMMA_OFF",
  // "covid" is an ordinary dictionary word by now.
  "COVID_19",
  // "25-30 minutes": nobody types an en dash, and the reader is not misled.
  "HYPHEN_TO_EN",
].join(",");

const DISABLED_CATEGORIES = "REPETITIONS_STYLE";

/**
 * Modern workplace and software vocabulary wrongly flagged as misspellings by
 * LanguageTool's static dictionary. Filtered ONLY for misspelling rules.
 */
const BUILTIN_ALLOWED_SPELLING_WORDS = new Set([
  "carryover",
  "signin",
  "signup",
  "signups",
  "oauth",
  "mutex",
  "runbook",
  "runbooks",
  "playbook",
  "playbooks",
  "monorepo",
  "codebase",
  "codebases",
  "standup",
  "standups",
  "onboarding",
  "webhook",
  "webhooks",
  "hotfix",
  "hotfixes",
  "changelog",
  "changelogs",
  "autosave",
  "autocomplete",
  "localhost",
  "async",
  "ooo",
  "okrs",
  "kpis",
  "saas",
  "b2b",
  "b2c",
  "mrr",
  "arr",
  "cron",
  "grpc",
  "graphql",
  "cors",
  "sse",
  "rbac",
  "sso",
  "jwt",
  "yaml",
  "sqlite",
  "pnpm",
  "vitest",
  "launchd",
  "homebrew",
  "macos",
  "cli",
  "sdk",
  "ngl",
  "repro",
  "npm",
  "omg",
  "sudoku",
  "ebook",
  "ebooks",
  "ensuite",
  "skillset",
  "skillsets",
  "matcha",
  "burrata",
  "athleisure",
  "situationship",
  "situationships",
  "doomscrolling",
  "agentic",
  "ramen",
  "gyoza",
  "lasagne",
  "tsp",
  "tbsp",
]);

type LtMatch = {
  offset: number;
  length: number;
  message: string;
  shortMessage?: string;
  replacements?: Array<{ value: string }>;
  rule?: {
    id?: string;
    description?: string;
    issueType?: string;
    category?: {
      id?: string;
      name?: string;
    };
  };
};

type LtCheckResponse = {
  matches?: LtMatch[];
  language?: {
    detectedLanguage?: {
      code?: string;
    };
  };
};

type RelativeSuggestion = Omit<Suggestion, "id">;

/**
 * A Capitalized word or ALL-CAPS token is a name first (Benfica, Notion,
 * BENFICA): Hunspell's suggestions for names are dictionary guesses
 * ("Benefice"), never corrections — and the guesses sit within normal typo
 * edit distance, so distance cannot separate them from real fixes. The LT
 * misspelling layer therefore leaves every Capitalized/ALL-CAPS token alone,
 * and recall is carried where it belongs: the deterministic rules cover the
 * known misspellable words case-insensitively (teh, recieve, goverment,
 * thier, its-context, their-going-to...), wherever they sit in a sentence.
 */
export function isProperNounShape(token: string): boolean {
  // "THe" is a held shift key, not a name.
  if (/^\p{Lu}{2}\p{Ll}+$/u.test(token)) return false;
  return /^\p{Lu}[\p{L}\p{M}'’]+(?:-[\p{L}\p{M}'’]+)*$/u.test(token);
}

/** A code identifier such as "userId" or "getItemById". */
const isCamelCase = (token: string) => /^[a-z]{2,}(?:[A-Z][a-z0-9]+)+$/.test(token);

const NAME_PARTICLES = "da|das|de|del|della|den|der|di|do|dos|du|el|la|le|van|von";
const BEFORE_PARTICLE = new RegExp(`\\p{Lu}[\\p{L}\\p{M}'’-]*\\s+(?:(?:${NAME_PARTICLES})\\s+)?$`, "u");
const AFTER_PARTICLE = new RegExp(`^\\s+(?:(?:${NAME_PARTICLES})\\s+)?\\p{Lu}`, "u");

/** The "da" in "Estádio da Luz": a particle with a name on both sides. */
function isNameParticle(text: string, start: number, end: number): boolean {
  return (
    new RegExp(`^(?:${NAME_PARTICLES})$`).test(text.slice(start, end)) &&
    BEFORE_PARTICLE.test(text.slice(Math.max(0, start - 60), start)) &&
    AFTER_PARTICLE.test(text.slice(end, end + 20))
  );
}

const undouble = (word: string) => word.toLowerCase().replace(/(\p{L})\1/gu, "$1");

/** Common misspellings whose nearest dictionary word is not the one meant. */
const INTENDED: Record<string, string> = {
  alot: "a lot",
  alway: "always",
  childrens: "children",
  collegue: "colleague",
  definatly: "definitely",
  feeled: "felt",
  fourty: "forty",
  neice: "niece",
  particulary: "particularly",
  reconize: "recognize",
  runned: "ran",
  sieze: "seize",
  studing: "studying",
  theif: "thief",
  vehical: "vehicle",
  wendsday: "Wednesday",
  wich: "which",
};

/**
 * LanguageTool puts the nearest word first, which is often not the one meant.
 * A missing or extra double letter is the commonest slip ("realy" -> "really",
 * not "real"), and an acronym is rarely intended ("centr" -> "CENTR").
 */
export function rankSpellings(original: string, candidates: string[]): string[] {
  const rank = (candidate: string): number => {
    const isAcronym = candidate.length > 1 && candidate === candidate.toUpperCase();
    if (isAcronym && original !== original.toUpperCase()) return 2;
    return undouble(candidate) === undouble(original) ? 0 : 1;
  };
  const ranked = [...candidates].sort((a, b) => rank(a) - rank(b));
  const intended = INTENDED[original.toLowerCase()];
  if (!intended) return ranked;
  const first = /^\p{Lu}/u.test(original) ? intended[0].toUpperCase() + intended.slice(1) : intended;
  return [first, ...ranked.filter((candidate) => candidate !== first)];
}

const OBJECT_PRONOUN: Record<string, string> = { i: "me", he: "him", she: "her", we: "us", they: "them" };
const PAST_TIME = /\b(?:yesterday|last (?:night|week|weekend|month|year|summer|winter)|ago)\b[^.!?]*$/i;

/**
 * Several LanguageTool grammar rules list every form that would parse, with the
 * one that keeps the writer's meaning further down: "They was happy" is offered
 * "are" before "were", and "to he" becomes "to me". Put that one first.
 */
export function rankCorrections(
  ruleId: string,
  before: string,
  original: string,
  candidates: string[],
): string[] {
  const first = (wanted: (candidate: string) => boolean) => [
    ...candidates.filter(wanted),
    ...candidates.filter((candidate) => !wanted(candidate)),
  ];
  // "mums car" is never "mum scar": a fix that only moves the space comes last.
  if (ruleId.startsWith("MORFOLOGIK") && original.includes(" ")) {
    const letters = original.replaceAll(" ", "");
    return first((c) => c.replaceAll(" ", "") !== letters);
  }
  switch (ruleId) {
    case "PERS_PRONOUN_AGREEMENT":
      return original.toLowerCase() === "was" ? first((c) => c.toLowerCase() === "were") : candidates;
    case "HE_VERB_AGR":
      return PAST_TIME.test(before) ? first((c) => !c.endsWith("s")) : candidates;
    case "OBJECTIVE_CASE": {
      const [preposition, pronoun] = original.split(" ");
      return first((c) => c === `${preposition} ${OBJECT_PRONOUN[pronoun?.toLowerCase() ?? ""]}`);
    }
    case "PRP_PAST_PART":
      return first((c) => !c.includes("'"));
    case "TWO_CONNECTED_MODAL_VERBS":
      return candidates.filter((c) => !c.includes(","));
    case "THE_WHETHER":
      return first((c) => c.toLowerCase().includes("weather"));
    case "THIS_NNS":
      return candidates.map((c) => (/^those\b/i.test(original) ? c.replace(/^This\b/, "That").replace(/^this\b/, "that") : c));
    default:
      return candidates;
  }
}

/** Strip diacritics: "café" -> "cafe". */
const stripAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * An accent-only suggestion ("cafe" -> "café", "entree" -> "entrée") is never
 * an error: the unaccented spellings are standard English. Case-sensitive and
 * the replacement must actually differ — a case-only suggestion
 * ("microsoft" -> "Microsoft") is a real catch, not an accent nicety.
 */
export function isAccentOnly(original: string, replacements: Array<{ value: string }>): boolean {
  if (replacements.length === 0) return false;
  return replacements.every((r) => r.value !== original && stripAccents(r.value) === original);
}

/**
 * A "correction" that only appends a parenthetical annotation
 * ("5 pounds" -> "5 pounds (2.27 kg)") does not fix anything — it annotates.
 * Real corrections change the text, not decorate it.
 */
export function isParentheticalAnnotation(original: string, replacements: Array<{ value: string }>): boolean {
  if (replacements.length === 0) return false;
  const head = `${original} (`;
  return replacements.every((r) => r.value.startsWith(head));
}

export function mapLanguageToolCategory(match: LtMatch): Category {
  const catId = (match.rule?.category?.id ?? "").toUpperCase();
  const ruleId = (match.rule?.id ?? "").toUpperCase();
  const issueType = (match.rule?.issueType ?? "").toLowerCase();

  // Delivery: tone, register, formality, slang, inclusive language
  if (
    catId.includes("COLLOQUIAL") ||
    catId.includes("SLANG") ||
    catId.includes("PROFANITY") ||
    catId.includes("GENDER") ||
    catId.includes("INCLUSIVE") ||
    catId.includes("REGISTER") ||
    catId.includes("TONE") ||
    catId.includes("ARCHAI") ||
    ruleId.includes("INFORMAL") ||
    ruleId.includes("PROFANITY") ||
    ruleId.includes("OFFENSIVE") ||
    ruleId.includes("SEXIST") ||
    issueType === "register"
  ) {
    return "delivery";
  }

  // Engagement: repetitions, weak/cliche phrasing, variety
  if (
    catId.includes("REPETITION") ||
    catId.includes("CREATIVE") ||
    catId.includes("CLICHE") ||
    catId.includes("COLLOCATION") ||
    ruleId.includes("WORD_REPEAT") ||
    ruleId.includes("REP_") ||
    ruleId.includes("CLICHE") ||
    ruleId.includes("WEAK_") ||
    issueType === "duplication" && catId.includes("STYLE")
  ) {
    return "engagement";
  }

  // Clarity: redundancy, wordiness, plain English, passive voice, style
  if (
    catId.includes("REDUNDANCY") ||
    catId.includes("PLAIN_ENGLISH") ||
    catId.includes("STYLE") ||
    catId.includes("WIKIPEDIA") ||
    ruleId.includes("PASSIVE") ||
    ruleId.includes("WORDY") ||
    ruleId.includes("TOO_LONG_SENTENCE") ||
    ruleId.includes("REDUNDAN") ||
    issueType === "style"
  ) {
    return "clarity";
  }

  // Everything else (typos, spelling, grammar, punctuation, casing, confused words)
  return "correctness";
}

/** Shared production/eval precision policy. Only clear corrections survive. */
export function shouldIgnoreLanguageToolMatch(text: string, match: LtMatch): boolean {
  const start = match.offset;
  const end = start + match.length;
  const original = text.slice(start, end).trim().toLowerCase();
  for (const pattern of [/```[\s\S]*?```/g, /`[^`\n]+`/g, /https?:\/\/[^\s)>\]]+/g]) {
    for (const span of text.matchAll(pattern)) {
      if (start < span.index! + span[0].length && end > span.index!) return true;
    }
  }
  // Quoted material and reference lists are copied text; never correct them.
  if (intersectsProtected(start, end, findProtectedSpans(text))) return true;
  const issueType = (match.rule?.issueType ?? "").toLowerCase();
  const replacements = match.replacements ?? [];
  const token = text.slice(start, end).trim();
  if (issueType === "misspelling" && BUILTIN_ALLOWED_SPELLING_WORDS.has(original)) return true;
  // Hunspell name-guessing (category TYPOS, e.g. MORFOLOGIK) on Capitalized
  // or ALL-CAPS tokens is never a correction ("Benfica" -> "Benefice").
  // Confused-word rules (your/you're, there/their) are grammar, not
  // name-guessing, and keep their flags. The deterministic rules own the
  // known-typo recall case-insensitively (teh, recieve, dont...).
  const catId = (match.rule?.category?.id ?? "").toUpperCase();
  if (
    issueType === "misspelling" &&
    catId.includes("TYPO") &&
    (isProperNounShape(token) || isCamelCase(token) || isNameParticle(text, start, end))
  ) {
    return true;
  }
  // Accent-only suggestions (cafe -> café) are never errors in English.
  if ((issueType === "misspelling" || issueType === "typographical") && isAccentOnly(token, replacements)) return true;
  // Suggestions that only append a parenthetical ("5 pounds" -> "5 pounds
  // (2.27 kg)") annotate rather than correct — never wanted in prose.
  if (isParentheticalAnnotation(token, replacements)) return true;
  // This recommendation explicitly exempts short/closely connected clauses;
  // it is optional house style, unlike missing clause-boundary punctuation.
  if (match.message.includes("unless they are closely connected and short")) return true;
  // Informal contractions are casual English, not errors (gonna, wanna, kinda).
  if (["gonna", "wanna", "kinda"].includes(original) && match.message.includes("informal")) return true;
  // "ok" is as standard as "OK", and "the rebrand" is a noun, not a stray verb.
  if (original === "ok" && issueType === "locale-violation") return true;
  if (original === "rebrand" && match.rule?.id === "PREPOSITION_VERB") return true;
  // "2 tbsp" has no plural, and "ten pounds is too much" is one amount.
  if (match.rule?.id === "CD_NN" && /^(?:tbsp|tsp|oz|lb|kg|ml|cm|km|mph)$/.test(original)) return true;
  if (match.rule?.id === "AGREEMENT_SENT_START_2" && /^(?:is|was)$/.test(original) && /\b(?:pounds|dollars|euros|pence|cents|percent) $/i.test(text.slice(0, start))) return true;
  // "Revenue rose 12% year on year" is an adverb; only "year-on-year growth" takes hyphens.
  if (match.rule?.id === "EN_COMPOUNDS_YEAR_ON_YEAR" && !/^ (?!(?:to|and|in|from|while|but|as|at|by|for|with|because|since|despite|after)\b)[a-z]/.test(text.slice(end))) return true;
  // "Do he like": "Does" is the whole fix, and "Does he likes" would be wrong.
  if (match.rule?.id === "HE_VERB_AGR" && /(?:^|[.!?]\s+)Do(?:n['’]t)? (?:he|she|it) $/.test(text.slice(0, start))) return true;
  // "I no the answer" means "I know"; "most of people" means "most people". Usage rules say so.
  if (match.rule?.id === "I_NO_GOOD" && /^ (?:the|that|him|her|them|how|what|why|where)\b/.test(text.slice(end))) return true;
  if (match.rule?.id === "MOST_SOME_OF_NNS" && /\bmost of people$/.test(original)) return true;
  // "I no him" is "I know him", "he lead it last year" is "led", "break fluid" is "brake fluid".
  if (match.rule?.id === "I_IF" && /^ no\b/.test(text.slice(end))) return true;
  if (match.rule?.id === "HE_VERB_AGR" && original === "lead" && /^[^.!?]*\b(?:last|yesterday|ago|in (?:19|20)\d\d)\b/.test(text.slice(end))) return true;
  if (/\bbreak$/.test(original) && /^ (?:fluid|pads?|pedals?|discs?)\b/.test(text.slice(end))) return true;
  // "Tired so, I went" needs its comma moved, not "tired so; I went".
  if (original === "," && /[a-z] (?:so|but)$/.test(text.slice(0, start))) return true;
  // "womens team" is "women's team"; the speller only moves the space ("women steam").
  if (/^(?:wo)?mens\b|^childrens\b/i.test(original)) return true;
  // "It is depend on" means "it depends on" (IS_DEPEND_ON), not "is depended".
  if (match.rule?.id === "BEEN_PART_AGREEMENT" && original === "depend") return true;
  // Both the musical noun and conversational idiom are valid without a hyphen.
  if (original === "low key" && match.replacements?.some(r => r.value === "low-key")) return true;
  return false;
}

function buildShortTitle(match: LtMatch, category: Category): string {
  const issueType = (match.rule?.issueType ?? "").toLowerCase();
  const catName = match.rule?.category?.name?.trim();

  if (issueType === "misspelling") return "Spelling";
  if (issueType === "typographical") return "Punctuation";
  if (issueType === "duplication") return "Repeated word";
  if (catName && catName.length <= 36) return catName;

  switch (category) {
    case "correctness":
      return "Grammar & spelling";
    case "clarity":
      return "Clarity";
    case "engagement":
      return "Word choice";
    case "delivery":
      return "Tone & register";
  }
}

/** Command line for the local LanguageTool JVM. */
export function languageToolArgs(jarPath: string, cfgPath: string, port: number): string[] {
  return [
    "-Xms192m",
    // 512m was not enough: back-to-back near-cap picky analyses of huge
    // pastes exhausted the heap (java.lang.OutOfMemoryError observed in
    // the engine log). The host has 16 GB; 1024m gives the giant-request
    // transients room without touching the baseline footprint.
    "-Xmx1024m",
    // The JDK HTTP server writes headers and body separately. With Nagle on,
    // every keep-alive reply stalls ~40 ms on the client's delayed ACK (Linux).
    "-Dsun.net.httpserver.nodelay=true",
    "-cp",
    jarPath,
    "org.languagetool.server.HTTPServer",
    "--config",
    cfgPath,
    "--port",
    String(port),
  ];
}

export class RulesChecker {
  private ltUrl: string;
  private ltHost: string;
  private ltPort: number;
  private ltDir: string;
  private proc: ChildProcess | null = null;
  private startingPromise: Promise<void> | null = null;
  private agent = new Agent({
    connections: 16,
    keepAliveTimeout: 20_000,
    keepAliveMaxTimeout: 60_000,
    pipelining: 1,
    // A stuck LanguageTool must fail the check, not hold it for five minutes.
    headersTimeout: 60_000,
  });

  // Paragraph cache: `${lang}:${sha256(paragraphText)}` -> RelativeSuggestion[]
  private paraCache = new Map<string, RelativeSuggestion[]>();
  private readonly maxParaCache = 3000;

  // Full text cache: requestKey -> LT-only Suggestion[]
  private docCache = new Map<string, Suggestion[]>();
  private readonly maxDocCache = 200;

  // Style-rule results are a pure function of text + goals + dictionary.
  // Caching them alongside the LT results makes a warm unchanged check skip
  // every regex/document-context pass, which dominates long-document checks.
  private styleCache = new LruCache<string, Suggestion[]>(200);

  // Short-lived health memo so we do not ping /v2/languages on every check.
  private healthGate = new HealthGate(1500);

  // Bounded LanguageTool stderr tail for diagnosing JVM exits (OOM etc.).
  private ltStderrTail = "";

  // Per-document paragraph snapshots drive incremental re-checking. Baselines
  // are committed only for successful, non-cancelled checks.
  private incremental = new IncrementalTracker(128);

  constructor(opts?: { ltHost?: string; ltPort?: number; ltDir?: string }) {
    this.ltHost = opts?.ltHost ?? SERVER_CONFIG.ltHost;
    this.ltPort = opts?.ltPort ?? SERVER_CONFIG.ltPort;
    this.ltDir = opts?.ltDir ?? SERVER_CONFIG.ltDir;
    this.ltUrl =
      process.env.QUILL_LT_URL ?? `http://${this.ltHost}:${this.ltPort}`;
  }

  async start(): Promise<void> {
    if (this.startingPromise) return this.startingPromise;
    this.startingPromise = this.doStart();
    try {
      await this.startingPromise;
    } finally {
      this.startingPromise = null;
    }
  }

  private async doStart(): Promise<void> {
    // If an LT instance is already healthy on the target URL, reuse it
    if (await this.isHealthy()) {
      await this.warmup();
      return;
    }

    const jarPath = path.join(this.ltDir, "languagetool-server.jar");
    if (!fs.existsSync(jarPath)) {
      throw new Error(
        `LanguageTool server jar not found at ${jarPath}. Run scripts/setup.sh first.`,
      );
    }

    const javaBin = resolveJavaBinary();
    if (!javaBin) {
      throw new Error(
        "No working Java runtime found. Install OpenJDK 21 (e.g. brew install openjdk@21).",
      );
    }

    const dataDir = path.dirname(SERVER_CONFIG.dbPath);
    fs.mkdirSync(dataDir, { recursive: true });
    const cfgPath = path.join(dataDir, "languagetool.properties");
    fs.writeFileSync(
      cfgPath,
      [
        "maxCheckThreads=8",
        "cacheSize=1500",
        "cacheTTLSeconds=600",
        "pipelineCaching=true",
        "maxPipelinePoolSize=8",
        "pipelineExpireTimeInSeconds=3600",
        "maxTextLength=200000",
        "maxTextHardLength=200000",
      ].join("\n"),
      "utf8",
    );

    const proc = spawn(
      javaBin,
      languageToolArgs(jarPath, cfgPath, this.ltPort),
      {
        cwd: this.ltDir,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    drainChildStdout(proc);
    this.proc = proc;
    proc.stderr?.on("data", (chunk: Buffer) => {
      // Keep a bounded tail so a later JVM exit can be diagnosed (heap
      // exhaustion prints its reason to stderr).
      this.ltStderrTail = (this.ltStderrTail + chunk.toString("utf8")).slice(
        -2000,
      );
    });
    proc.on("exit", (code, exitSignal) => {
      const reason = this.ltStderrTail
        ? ` last stderr: ${this.ltStderrTail.replace(/\s+/g, " ").slice(-300)}`
        : "";
      console.error(
        `[quill-engine] ${new Date().toISOString()} LanguageTool exited (code=${code} signal=${exitSignal}); it restarts on the next check.${reason}`,
      );
      this.healthGate.invalidate();
      if (this.proc === proc) {
        this.proc = null;
      }
    });

    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null || proc.signalCode !== null) {
        throw new Error(
          `LanguageTool exited prematurely (${proc.exitCode ?? proc.signalCode}): ${this.ltStderrTail}`,
        );
      }
      if (await this.isHealthy()) {
        await this.warmup();
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    throw new Error(
      `LanguageTool did not become healthy on port ${this.ltPort}: ${this.ltStderrTail}`,
    );
  }

  private async warmup(): Promise<void> {
    const samples: Array<{ text: string; language: LanguageOption }> = [
      {
        text: "Warmup text for American English grammar and spelling pipeline.",
        language: "en-US",
      },
      {
        text: "Warmup text for British English grammar and spelling pipeline.",
        language: "en-GB",
      },
      {
        // A slightly longer picky-mode paragraph pre-loads the grammar,
        // spelling and style pipelines the first real check will need.
        text:
          "This warmup paragraph contains teh typo, a wordy in order to phrase, and a repeated repeated word so the picky pipeline is ready before the first user check.",
        language: "en-US",
      },
    ];
    await Promise.all(
      samples.map((s) =>
        this.queryLanguageTool(s.text, s.language).catch(() => []),
      ),
    );
  }

  async stop(): Promise<void> {
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      p.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            p.kill("SIGKILL");
          } catch {}
          resolve();
        }, 3000);
        p.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await this.agent.close();
  }

  async isHealthy(): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await undiciFetch(`${this.ltUrl}/v2/languages`, {
          method: "GET",
          dispatcher: this.agent,
          signal: controller.signal,
        });
        // Drain the body while the deadline is active so pooled sockets are reusable.
        await res.arrayBuffer();
        return res.ok;
      } catch {
        // Retry once on transient stale keep-alive socket or wake-up
      } finally {
        clearTimeout(timer);
      }
    }
    return false;
  }

  clearCaches(): void {
    this.paraCache.clear();
    this.docCache.clear();
    this.styleCache.clear();
    this.incremental.reset();
  }

  private getParaCache(key: string): RelativeSuggestion[] | undefined {
    const hit = this.paraCache.get(key);
    if (!hit) return undefined;
    this.paraCache.delete(key);
    this.paraCache.set(key, hit);
    return hit;
  }

  private setParaCache(key: string, value: RelativeSuggestion[]): void {
    if (this.paraCache.has(key)) this.paraCache.delete(key);
    this.paraCache.set(key, value);
    if (this.paraCache.size > this.maxParaCache) {
      const oldest = this.paraCache.keys().next().value;
      if (oldest !== undefined) this.paraCache.delete(oldest);
    }
  }

  private getDocCache(key: string): Suggestion[] | undefined {
    const hit = this.docCache.get(key);
    if (!hit) return undefined;
    this.docCache.delete(key);
    this.docCache.set(key, hit);
    return hit;
  }

  private setDocCache(key: string, value: Suggestion[]): void {
    if (this.docCache.has(key)) this.docCache.delete(key);
    this.docCache.set(key, value);
    if (this.docCache.size > this.maxDocCache) {
      const oldest = this.docCache.keys().next().value;
      if (oldest !== undefined) this.docCache.delete(oldest);
    }
  }

  private async queryLanguageTool(
    text: string,
    language: LanguageOption,
    signal?: AbortSignal,
  ): Promise<LtMatch[]> {
    const form = new URLSearchParams();
    form.set("text", text);
    form.set("language", language);
    if (language === "auto") {
      form.set("preferredVariants", "en-US,en-GB");
    }
    form.set("level", "picky");
    form.set("disabledRules", DISABLED_RULES);
    form.set("disabledCategories", DISABLED_CATEGORIES);

    const options = {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      dispatcher: this.agent,
      ...(signal ? { signal } : {}),
    } as const;

    await this.acquireLtSlot();
    try {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        let res: Awaited<ReturnType<typeof undiciFetch>>;
        try {
          res = await undiciFetch(`${this.ltUrl}/v2/check`, options);
        } catch (err) {
          // An abort is intentional (stale/cancelled check) and must not be
          // retried.
          if (signal?.aborted) throw err;
          lastError = err;
          // LanguageTool may have died mid-flight (JVM exit). Restart it —
          // the memoised start() collapses concurrent restarters — and
          // retry once; for a transient keep-alive socket close the retry
          // also helps.
          //
          // Give the slot back meanwhile: starting up runs warm-up checks that
          // need one, and a crash fails every slot holder at once.
          this.releaseLtSlot();
          try {
            const healthy = await this.isHealthy();
            if (!healthy) {
              await this.start();
              this.healthGate.markHealthy();
            }
          } finally {
            await this.acquireLtSlot();
          }
          continue;
        }

        if (res.ok) {
          const data = (await res.json()) as LtCheckResponse;
          return data.matches ?? [];
        }

        // Drain the error body so the pooled socket stays reusable.
        await res.arrayBuffer().catch(() => undefined);

        if (res.status >= 500 && attempt === 0) {
          // LT's own pool can briefly 500 under a burst (observed in the
          // concurrency probe); one short backoff absorbs it without
          // masking deterministic 4xx rejections.
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }

        throw new Error(`LanguageTool returned HTTP ${res.status}`);
      }
      throw lastError instanceof Error
        ? lastError
        : new Error("LanguageTool request failed");
    } finally {
      this.releaseLtSlot();
    }
  }

  /**
   * LT runs a lean 8-thread pool (`maxCheckThreads=8`). Submitting more
   * concurrent requests than that is self-inflicted overload — the pool
   * starts rejecting with HTTP 500 (observed with ~30 concurrent checks).
   * Every /v2/check call goes through this gate so the engine never hands
   * LanguageTool more work than it can chew; excess requests queue here.
   */
  private ltInFlight = 0;
  private readonly ltWaiters: Array<() => void> = [];
  private static readonly LT_MAX_CONCURRENT = 8;

  private async acquireLtSlot(): Promise<void> {
    if (this.ltInFlight < RulesChecker.LT_MAX_CONCURRENT) {
      this.ltInFlight++;
      return;
    }
    await new Promise<void>((resolve) => this.ltWaiters.push(resolve));
    // The slot is handed off by releaseLtSlot(), which keeps the count
    // unchanged — no new acquirer can sneak past the cap.
  }

  private releaseLtSlot(): void {
    const next = this.ltWaiters.shift();
    if (next) {
      next();
      return;
    }
    this.ltInFlight--;
  }

  private toRelativeSuggestions(
    paragraphText: string,
    matches: LtMatch[],
  ): RelativeSuggestion[] {
    const out: RelativeSuggestion[] = [];
    for (const match of matches) {
      if (shouldIgnoreLanguageToolMatch(paragraphText, match)) continue;
      let start = match.offset;
      let end = match.offset + match.length;

      // Some punctuation/spacing rules emit 0-length insertion spans; expand to 1 adjacent char if possible
      if (end === start && paragraphText.length > 0) {
        if (start < paragraphText.length) {
          end = start + 1;
        } else if (start > 0) {
          start = start - 1;
        }
      }

      if (start < 0 || end <= start || end > paragraphText.length) {
        continue;
      }

      const original = paragraphText.slice(start, end);
      if (!original) continue;

      const issueType = (match.rule?.issueType ?? "").toLowerCase();
      if (
        issueType === "misspelling" &&
        BUILTIN_ALLOWED_SPELLING_WORDS.has(original.trim().toLowerCase())
      ) {
        continue;
      }

      const candidates = (match.replacements ?? [])
        .map((r) => r.value)
        .filter((v) => typeof v === "string" && v !== original);
      const replacements = (
        issueType === "misspelling"
          ? rankSpellings(original, candidates)
          : rankCorrections(match.rule?.id ?? "", paragraphText.slice(0, start), original, candidates)
      ).slice(0, 5);

      const category = mapLanguageToolCategory(match);
      const title = buildShortTitle(match, category);
      const message =
        match.message?.trim() ||
        match.shortMessage?.trim() ||
        match.rule?.description?.trim() ||
        "Check this phrasing.";

      out.push({
        start,
        end,
        original,
        replacements,
        category,
        title,
        message,
        ...(match.rule?.description && match.rule.description !== message
          ? { explanation: match.rule.description }
          : {}),
        source: "rules",
      });
    }
    return out;
  }

  private async checkUncachedBatch(
    batchParas: TextParagraph[],
    language: LanguageOption,
    signal?: AbortSignal,
  ): Promise<Map<number, RelativeSuggestion[]>> {
    const result = new Map<number, RelativeSuggestion[]>();
    if (batchParas.length === 0) return result;

    // Size-bounded requests: a huge single paragraph (no line breaks) is cut
    // at sentence boundaries into several units, and joined batches never
    // exceed LanguageTool's request cap. Offsets map back exactly.
    const requests = buildLtRequests(batchParas);
    const chunkedParas = new Set<number>();
    for (const req of requests) {
      for (const u of req.units) {
        if (!u.isWholePara) chunkedParas.add(u.paraIndex);
        if (!result.has(u.paraIndex)) result.set(u.paraIndex, []);
      }
    }

    // Requests within one batch run with bounded concurrency: normal
    // documents produce exactly one request per batch (unchanged behavior),
    // while an oversized paragraph's chunks stay modest in number so the
    // JVM is never hit with more near-cap requests than its thread pool
    // already handles across batches.
    const CONCURRENCY = 4;
    const matchLists: LtMatch[][] = new Array(requests.length);
    let nextRequest = 0;
    const worker = async (): Promise<void> => {
      while (nextRequest < requests.length) {
        const i = nextRequest++;
        if (signal?.aborted) throw cancelledError();
        matchLists[i] = await this.queryLanguageTool(
          requests[i].text,
          language,
          signal,
        );
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, requests.length) }, worker),
    );

    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      for (const m of matchLists[i]) {
        const mEnd = m.offset + m.length;
        const owner = req.units.find(
          (u) => m.offset >= u.relStart && mEnd <= u.relEnd,
        );
        if (!owner) continue;
        const localMatch: LtMatch = {
          ...m,
          offset: owner.offsetInPara + (m.offset - owner.relStart),
        };
        const converted = this.toRelativeSuggestions(owner.paraText, [
          localMatch,
        ]);
        if (converted.length > 0) {
          result.get(owner.paraIndex)?.push(...converted);
        }
      }
    }

    // Whole-paragraph results are cacheable; an oversized paragraph's chunks
    // never match the paragraph's own cache key, so they are not stored.
    for (const p of batchParas) {
      if (chunkedParas.has(p.index)) continue;
      const rel = result.get(p.index) ?? [];
      this.setParaCache(`${language}:${sha256(p.text)}`, rel);
    }

    return result;
  }

  /**
   * Cache key covering every input that affects the merged result. Including
   * goals and dictionary prevents a stale style result when a client changes
   * goals without changing the text.
   */
  private requestKey(params: {
    text: string;
    language?: LanguageOption;
    goals?: Goals;
    dictionary?: string[];
  }): string {
    const goals = params.goals ? JSON.stringify(params.goals) : "";
    const dict = [...(params.dictionary ?? [])].sort().join("\u0000");
    return `${params.language ?? "auto"}:${sha256(
      `${params.text}\u0000${goals}\u0000${dict}`,
    )}`;
  }

  /** Internal counters exposed for the speed benchmark and tests. */
  getCacheStats(): {
    style: ReturnType<LruCache<string, Suggestion[]>["getStats"]>;
    documents: number;
  } {
    return {
      style: this.styleCache.getStats(),
      documents: this.incremental.size,
    };
  }

  async check(params: {
    text: string;
    language?: LanguageOption;
    goals?: Goals;
    dictionary?: string[];
    visibleRange?: { start: number; end: number };
    /** Enables per-document incremental diffing and stale-check cancellation. */
    documentId?: string;
    /** Aborts the work when the client disconnects or a newer check supersedes it. */
    signal?: AbortSignal;
  }): Promise<Suggestion[]> {
    const { signal } = params;
    if (signal?.aborted) throw cancelledError();

    const text = params.text;
    const language = params.language ?? "auto";
    const dictSet = new Set(
      (params.dictionary ?? [])
        .map((w) => w.trim().toLowerCase())
        .filter(Boolean),
    );

    if (text.trim().length === 0) {
      return [];
    }

    const key = this.requestKey(params);

    // Style suggestions are pure for a given (text, goals, dictionary). Caching
    // them next to the LT result lets a warm check skip every regex pass, which
    // is the dominant local cost on a 10,000-word document.
    let styleSuggestions = this.styleCache.get(key);
    if (!styleSuggestions) {
      styleSuggestions = runStyleRules({
        text,
        goals: params.goals,
        dictionary: params.dictionary,
      });
      if (!signal?.aborted) this.styleCache.set(key, styleSuggestions);
    }

    const docHit = this.getDocCache(key);
    if (docHit) {
      const filteredLt = docHit.filter(
        (s) => !isInDictionary(s.original, dictSet),
      );
      return mergeAndRankSuggestions(filteredLt, styleSuggestions);
    }

    // Ensure LanguageTool is running (handles restart if needed). The health
    // gate avoids a /v2/languages round-trip on every single check.
    const healthy = await this.healthGate.ensure(language, () =>
      this.isHealthy(),
    );
    if (!healthy) {
      await this.start();
      this.healthGate.markHealthy();
    }
    if (signal?.aborted) throw cancelledError();

    const paragraphs = splitParagraphs(text);
    if (paragraphs.length === 0) {
      return styleSuggestions;
    }

    // Incremental: with a documentId, compute exactly which paragraphs are new
    // since the last successful check of that document. The content-addressed
    // paragraph cache below still resolves unchanged paragraphs (it is shared
    // across documents), but this diff is what decides whether a check is a
    // cold long-document check that should use the visibleRange fast path.
    let diff: ParagraphDiff | undefined;
    if (params.documentId && this.incremental.has(params.documentId)) {
      diff = this.incremental.diff(params.documentId, paragraphs);
    }

    const resolvedByIndex = new Map<number, RelativeSuggestion[]>();
    const uncached: TextParagraph[] = [];

    for (const p of paragraphs) {
      const pKey = `${language}:${hashParagraph(p.text)}`;
      const cached = this.getParaCache(pKey);
      if (cached) {
        resolvedByIndex.set(p.index, cached);
      } else {
        uncached.push(p);
      }
    }

    // The number of genuinely new paragraphs (not merely cache misses) decides
    // whether visibleRange prioritisation is worthwhile.
    const newParagraphCount = diff ? diff.changed.length : uncached.length;

    let partialResult = false;
    if (uncached.length > 0) {
      const runBatches = async (paras: TextParagraph[]): Promise<void> => {
        if (paras.length === 0) return;
        if (signal?.aborted) throw cancelledError();
        // LT runs a lean 8-thread pool; keep one batch per thread so a cold
        // 1,000-word document finishes in well under 300 ms.
        const workers = Math.min(8, paras.length);
        const batchSize = Math.ceil(paras.length / workers);
        const batches: TextParagraph[][] = [];
        for (let i = 0; i < paras.length; i += batchSize) {
          batches.push(paras.slice(i, i + batchSize));
        }
        const results = await Promise.all(
          batches.map((b) =>
            this.checkUncachedBatch(b, language, signal),
          ),
        );
        for (const map of results) {
          for (const [idx, rels] of map.entries()) resolvedByIndex.set(idx, rels);
        }
      };

      const range = params.visibleRange;
      if (range && newParagraphCount > 6) {
        // On a cold, long document the extension sends the visible character
        // range. Check those paragraphs (plus immediate neighbours) first and
        // return immediately; the rest warm the paragraph cache in the
        // background so the next typing pause is complete and instant.
        const priority: TextParagraph[] = [];
        const deferred: TextParagraph[] = [];
        const overlaps = (p: TextParagraph) =>
          p.end >= range.start && p.start <= range.end;
        uncached.forEach((p, i) => {
          const near =
            (i > 0 && overlaps(uncached[i - 1])) ||
            (i < uncached.length - 1 && overlaps(uncached[i + 1]));
          (overlaps(p) || near ? priority : deferred).push(p);
        });
        if (priority.length) await runBatches(priority);
        if (deferred.length) {
          partialResult = true;
          void runBatches(deferred).catch(() => {
            // A background warm-up failure is harmless; the next check retries.
          });
        }
      } else {
        await runBatches(uncached);
      }
    }

    if (signal?.aborted) throw cancelledError();

    const allSuggestions: Suggestion[] = [];
    for (const p of paragraphs) {
      const rels = resolvedByIndex.get(p.index) ?? [];
      for (const rel of rels) {
        const absStart = p.start + rel.start;
        const absEnd = p.start + rel.end;
        const exactOriginal = text.slice(absStart, absEnd);
        if (exactOriginal !== rel.original) {
          continue;
        }
        allSuggestions.push({
          ...rel,
          id: suggestionId(
            absStart,
            absEnd,
            exactOriginal,
            rel.replacements[0],
          ),
          start: absStart,
          end: absEnd,
        });
      }
    }

    // Document-level protected spans (reference sections can start on an
    // earlier line than the paragraph a match belongs to). Quotes inside a
    // single paragraph are already handled by the shared LT policy; this
    // catches the spans the per-paragraph view cannot see.
    const docSpans = findProtectedSpans(text);
    const guardedSuggestions = allSuggestions.filter(
      (s) => !intersectsProtected(s.start, s.end, docSpans),
    );

    // A visible-range response is intentionally partial; caching it as the full
    // document would hide the deferred suggestions on the next identical check.
    if (!partialResult) this.setDocCache(key, guardedSuggestions);

    // Commit the incremental baseline only for a completed, non-cancelled
    // check so a stale request never marks un-checked text as "seen".
    if (params.documentId) {
      this.incremental.commit(
        params.documentId,
        diff ?? paragraphs.map((p) => hashParagraph(p.text)),
      );
    }

    const filteredLt = guardedSuggestions.filter(
      (s) => !isInDictionary(s.original, dictSet),
    );
    return mergeAndRankSuggestions(filteredLt, styleSuggestions);
  }
}

function cancelledError(): Error {
  const err = new Error("Check cancelled");
  err.name = "AbortError";
  return err;
}
