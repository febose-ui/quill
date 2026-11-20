import { describe, expect, it } from "vitest";
import { warmProxyHealth, type WarmupOptions } from "../src/ai/warmup.js";

function base(overrides: WarmupOptions = {}): WarmupOptions {
  return { log: () => {}, sleep: async () => {}, ...overrides };
}

describe("warmProxyHealth", () => {
  it("skips without a configured key and never probes", async () => {
    let probed = 0;
    const r = await warmProxyHealth(
      base({
        hasKey: () => false,
        probe: async () => {
          probed++;
          return true;
        },
      }),
    );
    expect(r).toEqual({ warmed: false, probes: 0, skipped: true });
    expect(probed).toBe(0);
  });

  it("warms on the first probe and reports it", async () => {
    const logs: string[] = [];
    const r = await warmProxyHealth(
      base({ hasKey: () => true, probe: async () => true, log: (m) => logs.push(m) }),
    );
    expect(r).toEqual({ warmed: true, probes: 1, skipped: false });
    expect(logs[0]).toContain("Model proxy warm after 1 probe(s)");
  });

  it("retries until the proxy answers, then stops", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const r = await warmProxyHealth(
      base({
        hasKey: () => true,
        delayMs: 250,
        probe: async () => ++calls >= 3,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    );
    expect(r).toEqual({ warmed: true, probes: 3, skipped: false });
    expect(sleeps).toEqual([250, 250]);
  });

  it("stays bounded when the proxy never warms up", async () => {
    const r = await warmProxyHealth(
      base({ hasKey: () => true, attempts: 4, probe: async () => false }),
    );
    expect(r).toEqual({ warmed: false, probes: 4, skipped: false });
  });

  it("probes with a generous budget — the point of the warmup", async () => {
    const budgets: number[] = [];
    await warmProxyHealth(
      base({
        hasKey: () => true,
        probe: async (ms) => {
          budgets.push(ms);
          return true;
        },
      }),
    );
    expect(budgets).toEqual([5000]);
  });
});
