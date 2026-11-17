/**
 * Model-seam runner for the held-out v2 evaluation.
 *
 * Uses ONLY the existing CLIProxyAPI analyzer path with the sanctioned fast
 * model (claude-haiku-5-5). The client sets no fallback when a modelOverride is
 * supplied and asserts the model is sanctioned, so this module can never route
 * to Grok. Opus is the hard-rewrite model and is never referenced here.
 */
import { execFileSync } from "node:child_process";
import { analyzeWithAI } from "../../src/ai/analyzer.js";
import { checkProxyHealth } from "../../src/ai/client.js";
import {
  assertSanctionedModel,
  getProxyApiKey,
  MODELS_CONFIG,
  REWRITE_MODELS,
} from "../../src/config.js";
import type { LanguageOption, Suggestion } from "../../src/types.js";

/** Engine-compatible suggestion shape (kept local to avoid touching src/types.ts). */
export type SuggestionLike = Suggestion;

/** The one model this runner is allowed to use. */
const FAST_MODEL = REWRITE_MODELS.fast; // "claude-haiku-5-5"
assertSanctionedModel(FAST_MODEL);

function normalizeLanguage(language: string): LanguageOption {
  const l = (language ?? "").trim();
  return l === "en-US" || l === "en-GB" ? l : "auto";
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function isLocalUrl(url: string): boolean {
  try {
    const h = normalizeHost(new URL(url).hostname);
    return (
      h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "0.0.0.0"
    );
  } catch {
    return false;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(invalid URL)";
  }
}

/** Synchronous local TCP probe used by the key-free availability reporter. */
function tcpProbe(host: string, port: number, timeoutMs = 800): boolean {
  const seconds = String(Math.max(1, Math.ceil(timeoutMs / 1000)));
  try {
    execFileSync("nc", ["-z", "-w", seconds, host, String(port)], {
      stdio: "ignore",
      timeout: timeoutMs + 400,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Run the existing fast analyzer with ONLY claude-haiku-5-5, then normalise and
 * validate its suggestions against the original text using UTF-16 offsets.
 * Invalid spans are dropped. A failed request yields an empty array with a
 * key-free, clearly reported reason on stderr.
 */
export async function runFastAI(
  text: string,
  language: string,
): Promise<SuggestionLike[]> {
  if (!text || text.length === 0) return [];

  let raw: Suggestion[];
  try {
    const result = await analyzeWithAI({
      text,
      language: normalizeLanguage(language),
      modelOverride: FAST_MODEL,
      skipCache: true,
    });
    raw = result.suggestions;
  } catch (err) {
    // Log only the error class name: raw error text can echo request details.
    const kind = err instanceof Error && err.name ? err.name : "Error";
    console.warn(
      `[heldout-v2/ai] fast model ${FAST_MODEL} request failed (${kind}); returning empty suggestions.`,
    );
    return [];
  }

  const out: SuggestionLike[] = [];
  const seen = new Set<string>();
  for (const s of raw) {
    if (!s || typeof s.start !== "number" || typeof s.end !== "number") {
      continue;
    }
    if (!Number.isInteger(s.start) || !Number.isInteger(s.end)) continue;
    if (s.start < 0 || s.end <= s.start || s.end > text.length) continue;

    // UTF-16 offset validation: JS slice indices and the model-reported span
    // must reproduce the original verbatim. Drop anything that does not.
    if (text.slice(s.start, s.end) !== s.original) continue;

    const key = `${s.start}:${s.end}:${s.original}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const replacements = Array.isArray(s.replacements)
      ? s.replacements
          .filter(
            (r): r is string => typeof r === "string" && r.length > 0 && r !== s.original,
          )
          .slice(0, 5)
      : [];

    out.push({
      id: s.id,
      start: s.start,
      end: s.end,
      original: s.original,
      replacements,
      category: s.category,
      title: s.title,
      message: s.message,
      ...(s.explanation ? { explanation: s.explanation } : {}),
      source: "ai",
    });
  }
  return out;
}

/**
 * Report whether the configured local model proxy looks ready. Never reads a
 * key into the output or prints/logs it — it only checks presence and
 * reachability. Awaiting this value is harmless (await on a plain object).
 */
export function modelAvailability(): { available: boolean; reason: string } {
  const base = MODELS_CONFIG.proxyBaseUrl;
  if (!isLocalUrl(base)) {
    return {
      available: false,
      reason: `configured model proxy is not local (host=${hostOf(base)}); local-only seam required`,
    };
  }

  const key = getProxyApiKey();
  if (!key) {
    return {
      available: false,
      reason: "CLIProxyAPI key not configured (getProxyApiKey returned no key)",
    };
  }

  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return { available: false, reason: `invalid model proxy URL: ${hostOf(base)}` };
  }
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  if (!tcpProbe(normalizeHost(url.hostname), port)) {
    return {
      available: false,
      reason: `local model proxy not reachable at ${url.host} (TCP probe failed)`,
    };
  }

  return {
    available: true,
    reason: `local model proxy reachable at ${url.host}; fast model ${FAST_MODEL} configured (key present, not logged)`,
  };
}

/**
 * Stronger, async availability check: confirms /models responds with the
 * configured key via the engine's existing checkProxyHealth helper. That
 * helper uses the key only as a Bearer header and never logs it.
 */
export async function modelAvailabilityAsync(): Promise<{
  available: boolean;
  reason: string;
}> {
  const sync = modelAvailability();
  if (!sync.available) return sync;

  const ok = await checkProxyHealth(1500);
  return ok
    ? {
        available: true,
        reason: `local model proxy /models responded OK at ${hostOf(MODELS_CONFIG.proxyBaseUrl)}; fast model ${FAST_MODEL}`,
      }
    : {
        available: false,
        reason: `local model proxy /models did not respond OK at ${hostOf(MODELS_CONFIG.proxyBaseUrl)}`,
      };
}
