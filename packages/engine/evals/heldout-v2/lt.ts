/**
 * Local-only LanguageTool runner for the held-out v2 evaluation.
 *
 * This module never downloads anything and never talks to a remote LanguageTool
 * API. It first reuses an already-running local instance on the configured
 * port; otherwise it starts a private, local Java process on a free port with a
 * modest heap and tears it down when the caller's callback finishes.
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Agent, fetch as undiciFetch } from "undici";
import {
  ENGINE_ROOT,
  SERVER_CONFIG,
  resolveJavaBinary,
} from "../../src/config.js";
import { mapLanguageToolCategory, shouldIgnoreLanguageToolMatch } from "../../src/rules/languagetool.js";
import type { Suggestion } from "../../src/types.js";
import { drainChildStdout } from "../../src/utils/process-output.js";
import { suggestionId } from "../../src/utils/hash.js";

/** Engine-compatible suggestion shape (kept local to avoid touching src/types.ts). */
export type SuggestionLike = Suggestion;

export type LtCheck = (
  text: string,
  language: string,
) => Promise<SuggestionLike[]>;

/** Mirrors RulesChecker's LT match shape so mapLanguageToolCategory stays compatible. */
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
    category?: { id?: string; name?: string };
  };
};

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
].join(",");

const DISABLED_CATEGORIES = "REPETITIONS_STYLE";
const READY_TIMEOUT_MS = 25_000;
const CHECK_TIMEOUT_MS = 30_000;

type Acquired = {
  /** Null when no local LT is available; `reason` then explains why. */
  url: string | null;
  /** Non-null only for a process we spawned and must clean up. */
  proc: ChildProcess | null;
  /** Temporary config directory we created, if any. */
  tempConfigDir: string | null;
  reason: string;
};

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function isLocalHost(host: string): boolean {
  const h = normalizeHost(host);
  return (
    h === "127.0.0.1" ||
    h === "localhost" ||
    h === "::1" ||
    h === "0.0.0.0"
  );
}

function hostOfUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function configuredTarget(): { url: string; port: number } {
  const explicit = process.env.QUILL_LT_URL?.trim();
  // QUILL_EVAL_LT_PORT is the harness override used by evals/run-evals.ts;
  // SERVER_CONFIG.ltPort already honours QUILL_LT_PORT.
  const port = Number(process.env.QUILL_EVAL_LT_PORT ?? SERVER_CONFIG.ltPort);
  if (explicit) {
    return { url: explicit.replace(/\/+$/, ""), port };
  }
  return { url: `http://${SERVER_CONFIG.ltHost}:${port}`, port };
}

async function isHealthy(
  url: string,
  agent: Agent,
  timeoutMs = 2_000,
): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await undiciFetch(`${url}/v2/languages`, {
        method: "GET",
        dispatcher: agent,
        signal: controller.signal,
      });
      // Drain the body while the deadline is active so pooled sockets are reusable.
      await res.arrayBuffer();
      return res.ok;
    } catch {
      // Retry once on a transient socket error.
    } finally {
      clearTimeout(timer);
    }
  }
  return false;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function stopProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const p = proc;
  p.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        p.kill("SIGKILL");
      } catch {
        // Already gone.
      }
      resolve();
    }, 3_000);
    p.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function cleanupTemp(dir: string | null): void {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup.
  }
}

async function acquire(agent: Agent): Promise<Acquired> {
  const target = configuredTarget();

  // Local-only: refuse a remote/forwarded LT endpoint outright.
  if (!isLocalHost(hostOfUrl(target.url))) {
    return {
      url: null,
      proc: null,
      tempConfigDir: null,
      reason: `configured LanguageTool host "${hostOfUrl(target.url) || "?"}" is not local; remote LT is not allowed`,
    };
  }

  if (await isHealthy(target.url, agent)) {
    // Reuse the existing local instance; we do NOT own it, so we never kill it.
    return { url: target.url, proc: null, tempConfigDir: null, reason: "" };
  }

  const jarPath = path.join(SERVER_CONFIG.ltDir, "languagetool-server.jar");
  if (!fs.existsSync(jarPath)) {
    return {
      url: null,
      proc: null,
      tempConfigDir: null,
      reason: `LanguageTool server jar not found at ${jarPath}`,
    };
  }

  const javaBin = resolveJavaBinary();
  if (!javaBin) {
    return {
      url: null,
      proc: null,
      tempConfigDir: null,
      reason: "no working Java runtime found (resolveJavaBinary returned null)",
    };
  }

  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}`;

  // Prefer the shipped config. Only if it is absent do we create a throwaway
  // config in a temp dir (removed in cleanup), so we never mutate the repo.
  let cfgPath = path.join(ENGINE_ROOT, "data", "languagetool.properties");
  let tempConfigDir: string | null = null;
  if (!fs.existsSync(cfgPath)) {
    tempConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), "quill-lt-"));
    cfgPath = path.join(tempConfigDir, "languagetool.properties");
    fs.writeFileSync(
      cfgPath,
      [
        "maxCheckThreads=8",
        "cacheSize=1500",
        "cacheTTLSeconds=600",
        "pipelineCaching=true",
        "maxPipelinePoolSize=8",
        "maxTextLength=200000",
        "maxTextHardLength=200000",
      ].join("\n"),
      "utf8",
    );
  }

  const proc = spawn(
    javaBin,
    [
      "-Xms192m",
      "-Xmx512m",
      "-cp",
      jarPath,
      "org.languagetool.server.HTTPServer",
      "--config",
      cfgPath,
      "--port",
      String(port),
    ],
    { cwd: SERVER_CONFIG.ltDir, stdio: ["ignore", "pipe", "pipe"] },
  );

  drainChildStdout(proc);
  let stderrTail = "";
  // A holder object avoids TS narrowing a closure-assigned `let` to `never`.
  const spawnState: { error: Error | null } = { error: null };
  proc.stderr?.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-800);
  });
  proc.on("error", (err) => {
    spawnState.error = err;
  });

  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (spawnState.error) {
      await stopProcess(proc);
      cleanupTemp(tempConfigDir);
      return {
        url: null,
        proc: null,
        tempConfigDir: null,
        reason: `failed to spawn local LanguageTool: ${spawnState.error.message}`,
      };
    }
    if (proc.exitCode !== null) {
      await stopProcess(proc);
      cleanupTemp(tempConfigDir);
      return {
        url: null,
        proc: null,
        tempConfigDir: null,
        reason: `LanguageTool exited prematurely (${proc.exitCode}): ${stderrTail}`.trim(),
      };
    }
    if (await isHealthy(url, agent)) {
      return { url, proc, tempConfigDir, reason: "" };
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  await stopProcess(proc);
  cleanupTemp(tempConfigDir);
  return {
    url: null,
    proc: null,
    tempConfigDir: null,
    reason: `LanguageTool did not become healthy on port ${port} within ${READY_TIMEOUT_MS}ms: ${stderrTail}`.trim(),
  };
}

function toSuggestions(text: string, matches: LtMatch[]): SuggestionLike[] {
  const out: SuggestionLike[] = [];
  for (const match of matches) {
    if (shouldIgnoreLanguageToolMatch(text, match)) continue;
    let start = match.offset;
    let end = match.offset + match.length;
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue;

    // LT can emit 0-length insertion spans; expand to one adjacent character.
    if (end === start && text.length > 0) {
      if (start < text.length) end = start + 1;
      else if (start > 0) start = start - 1;
    }
    if (start < 0 || end <= start || end > text.length) continue;

    const original = text.slice(start, end);
    if (!original) continue;
    // LT offsets are UTF-16 code units, exactly like JS string indices. Drop
    // anything that does not round-trip to the verbatim source slice.
    if (text.slice(start, end) !== original) continue;

    const replacements = (match.replacements ?? [])
      .map((r) => r?.value)
      .filter(
        (v): v is string =>
          typeof v === "string" && v.length > 0 && v !== original,
      )
      .slice(0, 5);

    const category = mapLanguageToolCategory(match);
    const issueType = (match.rule?.issueType ?? "").toLowerCase();
    const catName = match.rule?.category?.name?.trim();
    const title =
      issueType === "misspelling"
        ? "Spelling"
        : issueType === "typographical"
          ? "Punctuation"
          : issueType === "duplication"
            ? "Repeated word"
            : catName && catName.length <= 36
              ? catName
              : category === "correctness"
                ? "Grammar & spelling"
                : category === "clarity"
                  ? "Clarity"
                  : category === "engagement"
                    ? "Word choice"
                    : "Tone & register";

    const message =
      match.message?.trim() ||
      match.shortMessage?.trim() ||
      match.rule?.description?.trim() ||
      "Check this phrasing.";
    const description = match.rule?.description?.trim();
    const explanation = description && description !== message ? description : undefined;

    out.push({
      id: suggestionId(start, end, original, replacements[0]),
      start,
      end,
      original,
      replacements,
      category,
      title,
      message,
      ...(explanation ? { explanation } : {}),
      source: "rules",
    });
  }
  return out;
}

function makeCheck(url: string, agent: Agent): LtCheck {
  return async (text: string, language: string): Promise<SuggestionLike[]> => {
    if (!text || text.length === 0) return [];

    const form = new URLSearchParams();
    form.set("text", text);
    const lang = (language ?? "").trim() || "auto";
    form.set("language", lang);
    if (lang === "auto" || lang === "en") {
      form.set("preferredVariants", "en-US,en-GB");
    }
    form.set("level", "picky");
    form.set("disabledRules", DISABLED_RULES);
    form.set("disabledCategories", DISABLED_CATEGORIES);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    let res: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      res = await undiciFetch(`${url}/v2/check`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        dispatcher: agent,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      throw new Error(`LanguageTool returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as { matches?: LtMatch[] };
    return toSuggestions(text, data.matches ?? []);
  };
}

/**
 * Run `fn` with a `check(text, language)` backed by a local LanguageTool.
 *
 * If no local LT is available the run fails rather than silently scoring a
 * different configuration; a reason is written to stderr. Any process
 * we spawn is always terminated before this function returns.
 */
export async function withLocalLanguageTool<T>(
  fn: (check: LtCheck) => Promise<T>,
): Promise<T> {
  const agent = new Agent({
    connections: 8,
    keepAliveTimeout: 20_000,
    keepAliveMaxTimeout: 60_000,
    pipelining: 1,
  });

  let acquired: Acquired;
  try {
    acquired = await acquire(agent);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(
      `[heldout-v2/lt] Could not initialise local LanguageTool: ${reason}. Returning empty suggestions.`,
    );
    try {
      throw new Error("Local LanguageTool unavailable; evaluation cannot run this config");
    } finally {
      await agent.close();
    }
  }

  if (!acquired.url) {
    console.warn(
      `[heldout-v2/lt] Local LanguageTool unavailable: ${acquired.reason}. Returning empty suggestions.`,
    );
    try {
      throw new Error("Local LanguageTool unavailable; evaluation cannot run this config");
    } finally {
      await agent.close();
    }
  }

  const check = makeCheck(acquired.url, agent);
  try {
    return await fn(check);
  } finally {
    if (acquired.proc) await stopProcess(acquired.proc);
    cleanupTemp(acquired.tempConfigDir);
    await agent.close();
  }
}
