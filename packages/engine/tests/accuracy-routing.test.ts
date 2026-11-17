import { describe, expect, it } from "vitest";
import {
  assertSanctionedModel,
  getProxyApiKey,
  MODELS_CONFIG,
  resolveRewriteModel,
  REWRITE_MODELS,
} from "../src/config.js";

describe("accuracy: model routing and key handling", () => {
  it("routes the fast path to Haiku 5.5 and hard rewrites to Opus 5.5", () => {
    expect(MODELS_CONFIG.fast.primary).toBe("claude-haiku-5-5");
    expect(REWRITE_MODELS.fast).toBe("claude-haiku-5-5");
    expect(REWRITE_MODELS.hard).toBe("claude-opus-5-5");
    expect(resolveRewriteModel(false)).toBe("claude-haiku-5-5");
    expect(resolveRewriteModel(true)).toBe("claude-opus-5-5");
  });

  it("never uses Grok 4.20 anywhere in model configuration", () => {
    expect(JSON.stringify(MODELS_CONFIG).toLowerCase()).not.toContain("grok");
    expect(JSON.stringify(REWRITE_MODELS).toLowerCase()).not.toContain("grok");
    expect(() => assertSanctionedModel("grok-4.20")).toThrow();
    expect(() => assertSanctionedModel("Grok 4.20")).toThrow();
    expect(() => assertSanctionedModel("")).toThrow();
    expect(() => assertSanctionedModel("claude-haiku-5-5")).not.toThrow();
    expect(() => assertSanctionedModel("claude-opus-5-5")).not.toThrow();
  });

  it("reads the proxy key at runtime only and never hard-codes it", () => {
    const previous = process.env.QUILL_PROXY_API_KEY;
    try {
      process.env.QUILL_PROXY_API_KEY = "runtime-only-test-key";
      expect(getProxyApiKey()).toBe("runtime-only-test-key");
      delete process.env.QUILL_PROXY_API_KEY;
      // With the env cleared, the shipped reader falls back to the on-disk conf
      // (or null); it must never contain the previous test value.
      expect(getProxyApiKey()).not.toBe("runtime-only-test-key");
    } finally {
      if (previous === undefined) delete process.env.QUILL_PROXY_API_KEY;
      else process.env.QUILL_PROXY_API_KEY = previous;
    }
  });
});
