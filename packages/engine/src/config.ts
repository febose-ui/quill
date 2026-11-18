import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import type { Quality } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_ROOT = path.resolve(__dirname, "..");

export const ENGINE_VERSION = "0.1.0";

export const MODELS_CONFIG = {
  proxyBaseUrl:
    process.env.QUILL_PROXY_BASE_URL ?? "http://127.0.0.1:8317/v1",
  confPath:
    process.env.QUILL_PROXY_CONF_PATH ??
    "/opt/homebrew/etc/cliproxyapi.conf",
  fast: {
    primary: "claude-haiku-5-5",
    fallback: "gemini-3.5-flash-lite",
    ttftTimeoutMs: Number(process.env.QUILL_FAST_TTFT_MS ?? 2000),
  },
  best: {
    primary: "claude-opus-5-5",
    fallback: "gemini-4-hydrogen-xhigh",
    ttftTimeoutMs: Number(process.env.QUILL_BEST_TTFT_MS ?? 12000),
  },
  think: {
    primary: "gemini-4-hydrogen-xhigh",
    fallback: "claude-opus-5-5",
    ttftTimeoutMs: Number(process.env.QUILL_THINK_TTFT_MS ?? 20000),
  },
} as const;

export function getModelSpec(quality: Quality = "fast") {
  return MODELS_CONFIG[quality];
}

/**
 * Hard rewrites (long rewrites, structural/ Formal register changes) use the
 * Opus "best" route; the interactive fast path stays on Haiku 5.5. These are
 * the only sanctioned model IDs — Grok 4.20 is explicitly never used.
 * (Regression: accuracy-routing.test.ts)
 */
export const REWRITE_MODELS = {
  fast: "claude-haiku-5-5",
  hard: "claude-opus-5-5",
} as const;

export function resolveRewriteModel(hard: boolean): string {
  return hard ? REWRITE_MODELS.hard : REWRITE_MODELS.fast;
}

/** Runtime guard: reject any non-sanctioned (e.g. Grok) model id. */
export function assertSanctionedModel(model: string): void {
  if (!model || /grok/i.test(model)) {
    throw new Error(`Refusing to use unsanctioned model: ${model || "(empty)"}`);
  }
}

export const SERVER_CONFIG = {
  host: process.env.QUILL_HOST ?? "127.0.0.1",
  port: Number(process.env.QUILL_PORT ?? 8730),
  ltHost: process.env.QUILL_LT_HOST ?? "127.0.0.1",
  ltPort: Number(process.env.QUILL_LT_PORT ?? 8731),
  ltDir:
    process.env.QUILL_LT_DIR ??
    path.join(ENGINE_ROOT, "vendor", "LanguageTool-6.6"),
  dbPath:
    process.env.QUILL_DB_PATH ??
    path.join(ENGINE_ROOT, "data", "quill.db"),
  originalityDbPath:
    process.env.QUILL_ORIGINALITY_DB_PATH ??
    path.join(ENGINE_ROOT, "data", "originality.db"),
};

let cachedConfKey: { mtimeMs: number; key: string } | null = null;

/**
 * Reads the CLIProxyAPI key at runtime from /opt/homebrew/etc/cliproxyapi.conf
 * (`access:` > `api-keys:`) or QUILL_PROXY_API_KEY for tests. Never prints or logs it.
 */
export function getProxyApiKey(): string | null {
  const envKey = process.env.QUILL_PROXY_API_KEY;
  if (envKey && envKey.trim().length > 0) {
    return envKey.trim();
  }

  try {
    const stat = fs.statSync(MODELS_CONFIG.confPath);
    if (cachedConfKey && cachedConfKey.mtimeMs === stat.mtimeMs) {
      return cachedConfKey.key;
    }

    const raw = fs.readFileSync(MODELS_CONFIG.confPath, "utf8");
    const parsed = YAML.parse(raw) as {
      access?: { "api-keys"?: unknown };
    } | null;

    const apiKeys = parsed?.access?.["api-keys"];
    if (Array.isArray(apiKeys)) {
      for (const entry of apiKeys) {
        if (typeof entry === "string" && entry.trim().length > 0) {
          const key = entry.trim();
          cachedConfKey = { mtimeMs: stat.mtimeMs, key };
          return key;
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function resolveJavaBinary(): string | null {
  const candidates: string[] = [];
  if (process.env.QUILL_JAVA_BIN) {
    candidates.push(process.env.QUILL_JAVA_BIN);
  }
  if (process.env.JAVA_HOME) {
    candidates.push(path.join(process.env.JAVA_HOME, "bin", "java"));
  }
  candidates.push(
    "/opt/homebrew/opt/openjdk@21/bin/java",
    "/opt/homebrew/opt/openjdk/bin/java",
    "/usr/local/opt/openjdk@21/bin/java",
    "/usr/local/opt/openjdk/bin/java",
  );

  try {
    const javaHome = execFileSync("/usr/libexec/java_home", [], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1500,
    }).trim();
    if (javaHome) {
      candidates.push(path.join(javaHome, "bin", "java"));
    }
  } catch {
    // /usr/libexec/java_home returns non-zero if no system JDK registered
  }

  candidates.push("java");

  for (const bin of candidates) {
    if (bin !== "java" && !fs.existsSync(bin)) {
      continue;
    }
    try {
      execFileSync(bin, ["-version"], {
        stdio: ["ignore", "ignore", "ignore"],
        timeout: 8000,
      });
      return bin;
    } catch {
      // Try next candidate
    }
  }

  return null;
}
