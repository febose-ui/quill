import { Agent, fetch as undiciFetch } from "undici";
import { assertSanctionedModel, getModelSpec, getProxyApiKey, MODELS_CONFIG } from "../config.js";
import type { Quality } from "../types.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type StreamOptions = {
  quality?: Quality;
  modelOverride?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
  onModelUsed?: (model: string, fellBack: boolean) => void;
  /** Override the quality's default time-to-first-token deadline (used by /rewrite). */
  ttftTimeoutMs?: number;
  /** When true, reasoning-only tokens do not satisfy the TTFT deadline. */
  firstTokenRequiresContent?: boolean;
};

export type StreamResult = {
  model: string;
  fellBack: boolean;
  /** The model stopped at the token limit, so its text is incomplete. */
  truncated: boolean;
};

export type CompleteOptions = Omit<StreamOptions, "onDelta"> & {
  totalTimeoutMs?: number;
  /** Return what arrived, marked `timedOut`, instead of throwing at `totalTimeoutMs`. */
  keepPartial?: boolean;
};

const FALLBACK_TTFT_MS = 20_000;

const proxyAgent = new Agent({
  keepAliveTimeout: 60_000,
  keepAliveMaxTimeout: 300_000,
  connections: 16,
  pipelining: 1,
});

export class ProxyAuthError extends Error {
  constructor(message = "CLIProxyAPI key not configured") {
    super(message);
    this.name = "ProxyAuthError";
  }
}

export class ProxyUpstreamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ProxyUpstreamError";
    this.status = status;
  }
}

export function closeProxyAgent(): Promise<void> {
  return proxyAgent.close();
}

export async function checkProxyHealth(timeoutMs = 1500): Promise<boolean> {
  const key = getProxyApiKey();
  if (!key) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await undiciFetch(`${MODELS_CONFIG.proxyBaseUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      dispatcher: proxyAgent,
      signal: controller.signal,
    });
    // Drain the body while the deadline is active so pooled sockets are reusable.
    await res.arrayBuffer();
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function streamSingleModel(params: {
  model: string;
  apiKey: string;
  messages: ChatMessage[];
  temperature: number;
  maxTokens: number;
  ttftTimeoutMs?: number;
  /** Reasoning tokens alone do not count as the first token when this is set. */
  firstTokenRequiresContent?: boolean;
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<{ truncated: boolean }> {
  const {
    model,
    apiKey,
    messages,
    temperature,
    maxTokens,
    ttftTimeoutMs,
    firstTokenRequiresContent,
    signal,
    onDelta,
  } = params;

  const localController = new AbortController();
  let timedOutBeforeFirstToken = false;
  let receivedFirstToken = false;
  let receivedContent = false;
  let truncated = false;

  const onParentAbort = () => localController.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let ttftTimer: NodeJS.Timeout | undefined;
  if (ttftTimeoutMs && ttftTimeoutMs > 0) {
    ttftTimer = setTimeout(() => {
      if (!receivedFirstToken) {
        timedOutBeforeFirstToken = true;
        localController.abort(new Error("TTFT timeout"));
      }
    }, ttftTimeoutMs);
  }

  try {
    const res = await undiciFetch(
      `${MODELS_CONFIG.proxyBaseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
        }),
        dispatcher: proxyAgent,
        signal: localController.signal,
      },
    );

    if (!res.ok) {
      let errText = "";
      try {
        errText = (await res.text()).slice(0, 300);
      } catch {
        errText = res.statusText;
      }
      throw new ProxyUpstreamError(
        res.status,
        `Upstream model ${model} failed (${res.status}): ${errText}`,
      );
    }

    if (!res.body) {
      throw new ProxyUpstreamError(502, "Upstream response has no body");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    let ended = false;
    while (!ended) {
      const { value, done } = await reader.read();
      ended = done;
      // The last line may arrive without a line break.
      buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });

      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line || line.startsWith(":")) continue;
        if (!line.startsWith("data:")) continue;

        const payload = line.slice(5).trim();
        if (payload === "[DONE]") {
          ended = true;
          break;
        }
        try {
          const parsed = JSON.parse(payload) as {
            error?: { message?: string };
            choices?: Array<{
              delta?: { content?: string; reasoning_content?: string };
              message?: { content?: string };
              finish_reason?: string | null;
            }>;
          };
          if (parsed.error) {
            throw new ProxyUpstreamError(
              502,
              parsed.error.message ?? "Upstream stream error",
            );
          }
          const choice = parsed.choices?.[0];
          if (choice?.finish_reason === "length") truncated = true;
          const delta = choice?.delta?.content ?? choice?.message?.content;
          if (typeof delta === "string" && delta.length > 0) {
            receivedContent = true;
            if (!receivedFirstToken) {
              receivedFirstToken = true;
              if (ttftTimer) clearTimeout(ttftTimer);
            }
            onDelta(delta);
          } else if (
            !receivedFirstToken &&
            typeof choice?.delta?.reasoning_content === "string" &&
            choice.delta.reasoning_content.length > 0 &&
            !firstTokenRequiresContent
          ) {
            // Model is actively streaming reasoning tokens; keep the request
            // alive. For latency-critical routes (firstTokenRequiresContent)
            // reasoning does NOT count: users need to see actual words.
            receivedFirstToken = true;
            if (ttftTimer) clearTimeout(ttftTimer);
          }
        } catch (err) {
          if (err instanceof ProxyUpstreamError) throw err;
          // Ignore malformed keepalive/partial lines
        }
      }
    }
    if (!receivedContent) {
      throw new ProxyUpstreamError(502, `Model ${model} returned no text`);
    }
    return { truncated };
  } catch (err) {
    if (timedOutBeforeFirstToken) {
      throw new ProxyUpstreamError(
        504,
        `Model ${model} exceeded ${ttftTimeoutMs}ms TTFT timeout`,
      );
    }
    throw err;
  } finally {
    if (ttftTimer) clearTimeout(ttftTimer);
    if (signal) {
      signal.removeEventListener("abort", onParentAbort);
    }
  }
}

export async function streamChatCompletion(
  options: StreamOptions,
): Promise<StreamResult> {
  const apiKey = getProxyApiKey();
  if (!apiKey) {
    throw new ProxyAuthError(
      "CLIProxyAPI key missing in /opt/homebrew/etc/cliproxyapi.conf",
    );
  }

  const quality = options.quality ?? "fast";
  const spec = getModelSpec(quality);
  const primaryModel = options.modelOverride ?? spec.primary;
  const fallbackModel = options.modelOverride ? null : spec.fallback;
  // Never route to an unsanctioned model (Grok 4.20) at the client boundary.
  assertSanctionedModel(primaryModel);
  if (fallbackModel) assertSanctionedModel(fallbackModel);
  const temperature = options.temperature ?? 0.3;
  const maxTokens = options.maxTokens ?? 2048;

  let emittedAnyDelta = false;
  const wrappedOnDelta = (delta: string) => {
    emittedAnyDelta = true;
    options.onDelta(delta);
  };

  try {
    const { truncated } = await streamSingleModel({
      model: primaryModel,
      apiKey,
      messages: options.messages,
      temperature,
      maxTokens,
      ttftTimeoutMs:
        options.ttftTimeoutMs ??
        (options.modelOverride ? undefined : spec.ttftTimeoutMs),
      firstTokenRequiresContent: options.firstTokenRequiresContent,
      signal: options.signal,
      onDelta: wrappedOnDelta,
    });
    options.onModelUsed?.(primaryModel, false);
    return { model: primaryModel, fellBack: false, truncated };
  } catch (err) {
    // Never fall back if caller aborted or we already streamed partial tokens
    if (options.signal?.aborted || emittedAnyDelta || !fallbackModel) {
      throw err;
    }

    const { truncated } = await streamSingleModel({
      model: fallbackModel,
      apiKey,
      messages: options.messages,
      temperature,
      maxTokens,
      // The last resort: patient, but a dead upstream must still end in an error.
      ttftTimeoutMs: FALLBACK_TTFT_MS,
      signal: options.signal,
      onDelta: options.onDelta,
    });
    options.onModelUsed?.(fallbackModel, true);
    return { model: fallbackModel, fellBack: true, truncated };
  }
}

/**
 * Interactive streaming for /rewrite: run the fast primary and the existing
 * fast fallback concurrently and emit deltas only from whichever produces the
 * first *content* token. The other request is aborted immediately. This keeps
 * claude-haiku-5-5 as the primary model (and keeps the fallback) while making
 * the first visible word independent of a slow primary warm-up.
 */
export async function streamChatCompletionFirstWins(
  options: StreamOptions,
): Promise<StreamResult> {
  const apiKey = getProxyApiKey();
  if (!apiKey) {
    throw new ProxyAuthError("CLIProxyAPI key missing in /opt/homebrew/etc/cliproxyapi.conf");
  }
  const spec = getModelSpec(options.quality ?? "fast");
  const models: string[] = [spec.primary, spec.fallback].filter(Boolean);
  if (models.length === 0) {
    throw new ProxyUpstreamError(502, "No models configured");
  }
  for (const model of models) assertSanctionedModel(model);

  const controllers = models.map(() => new AbortController());
  const onParentAbort = () => controllers.forEach((c) => c.abort(options.signal?.reason));
  if (options.signal) {
    if (options.signal.aborted) throw new DOMException("Aborted", "AbortError");
    options.signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let winner = -1;
  let truncated = false;
  let failures = 0;
  let lastError: unknown;
  const globalTimer = setTimeout(() => {
    controllers.forEach((c) => c.abort(new Error("Rewrite race timed out")));
  }, options.ttftTimeoutMs ?? 8000);

  const claim = (i: number): boolean => {
    if (winner !== -1 && winner !== i) return false;
    if (winner === -1) {
      winner = i;
      // The deadline is for the first word: a long rewrite may take longer.
      clearTimeout(globalTimer);
      controllers.forEach((c, j) => { if (j !== i) c.abort(new Error("Lost rewrite race")); });
    }
    return true;
  };

  try {
    const runs = models.map((model, i) =>
      streamSingleModel({
        model,
        apiKey,
        messages: options.messages,
        temperature: options.temperature ?? 0.3,
        maxTokens: options.maxTokens ?? 2048,
        signal: controllers[i].signal,
        onDelta: (delta) => {
          if (claim(i)) options.onDelta(delta);
        },
      }).then(
        (result) => {
          if (winner === i) truncated = result.truncated;
        },
        (err) => {
          if (winner === i) throw err;
          failures++;
          lastError = err;
        },
      ),
    );
    await Promise.all(runs);
    if (winner === -1) throw lastError ?? new ProxyUpstreamError(502, "No model produced output");
    const usedModel = models[winner];
    options.onModelUsed?.(usedModel, winner > 0);
    return { model: usedModel, fellBack: winner > 0, truncated };
  } finally {
    clearTimeout(globalTimer);
    if (options.signal) options.signal.removeEventListener("abort", onParentAbort);
  }
}

export async function completeChat(
  options: CompleteOptions,
): Promise<StreamResult & { text: string; timedOut: boolean }> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    options.signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let timeoutTimer: NodeJS.Timeout | undefined;
  let timedOut = false;
  if (options.totalTimeoutMs && options.totalTimeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("AI request timed out"));
    }, options.totalTimeoutMs);
  }

  let output = "";
  try {
    const result = await streamChatCompletion({
      ...options,
      signal: controller.signal,
      onDelta: (d) => {
        output += d;
      },
    });
    return { text: output, timedOut: false, ...result };
  } catch (err) {
    if (!options.keepPartial || !timedOut || !output) throw err;
    return { text: output, timedOut, model: "partial", fellBack: false, truncated: true };
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (options.signal) {
      options.signal.removeEventListener("abort", onParentAbort);
    }
  }
}
