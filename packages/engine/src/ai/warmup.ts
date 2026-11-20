/**
 * Boot-time model-proxy warmup.
 *
 * The proxy's first response after a cold start can exceed /health's tight
 * 1.5 s probe budget, so the first client health checks used to report
 * `ai:false` for roughly ten seconds until the proxy warmed itself. This
 * warmup performs that first slow probe in the background with a generous
 * budget, so the path is open by the time a client asks. It stays honest:
 * /health still measures the proxy on every call; nothing is cached or
 * faked — the probe simply happens here first.
 */
import { checkProxyHealth } from "./client.js";
import { getProxyApiKey } from "../config.js";

export type WarmupOptions = {
  /** Injectable for tests; defaults to the real proxy probe. */
  probe?: (timeoutMs: number) => Promise<boolean>;
  /** Injectable for tests; defaults to the configured proxy key check. */
  hasKey?: () => boolean;
  /** Injectable sleep for tests (resolves immediately by default). */
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  probeBudgetMs?: number;
  delayMs?: number;
  log?: (message: string) => void;
};

export type WarmupResult = {
  warmed: boolean;
  /** How many probes were actually sent. */
  probes: number;
  /** True when no key is configured and warming up is meaningless. */
  skipped: boolean;
};

export async function warmProxyHealth(
  opts: WarmupOptions = {},
): Promise<WarmupResult> {
  const probe = opts.probe ?? checkProxyHealth;
  const hasKey = opts.hasKey ?? (() => !!getProxyApiKey());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = opts.attempts ?? 12;
  const budget = opts.probeBudgetMs ?? 5000;
  const delay = opts.delayMs ?? 5000;
  const log = opts.log ?? ((m: string) => console.log(m));

  // Without a configured key, ai:false is the correct, permanent answer —
  // nothing to warm, and a probe loop would only produce a misleading
  // "still cold" error.
  if (!hasKey()) {
    log(
      "[quill-engine] No model proxy key configured; /health reports ai:false by design.",
    );
    return { warmed: false, probes: 0, skipped: true };
  }

  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (await probe(budget)) {
      log(`[quill-engine] Model proxy warm after ${attempt} probe(s).`);
      return { warmed: true, probes: attempt, skipped: false };
    }
    if (attempt < attempts) await sleep(delay);
  }
  console.error(
    `[quill-engine] Model proxy still cold after ${attempts} warmup probe(s); /health reports ai:false until it warms up.`,
  );
  return { warmed: false, probes: attempts, skipped: false };
}
