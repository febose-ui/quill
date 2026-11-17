import { describe, expect, it } from "vitest";
import { HealthGate, InFlightMap, LruCache } from "../src/utils/perf-cache.js";

describe("LruCache", () => {
  it("evicts the least-recently-used entry and promotes on get", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1); // promotes "a"
    cache.set("c", 3); // evicts "b"
    expect(cache.has("b")).toBe(false);
    expect(cache.has("a")).toBe(true);
    expect(cache.has("c")).toBe(true);
    expect(cache.getStats()).toMatchObject({
      hits: 1,
      misses: 0,
      evictions: 1,
      size: 2,
    });
  });

  it("counts misses and can be reset", () => {
    const cache = new LruCache<string, number>(2);
    expect(cache.get("missing")).toBeUndefined();
    expect(cache.getStats().misses).toBe(1);
    cache.resetStats();
    expect(cache.getStats().misses).toBe(0);
  });
});

describe("InFlightMap", () => {
  it("shares a single promise between concurrent callers", async () => {
    const map = new InFlightMap<string, number>();
    let started = 0;
    const work = () => {
      started++;
      return new Promise<number>((resolve) => setTimeout(() => resolve(7), 20));
    };

    const [a, b, c] = await Promise.all([
      map.run("key", work),
      map.run("key", work),
      map.run("key", work),
    ]);
    expect([a, b, c]).toEqual([7, 7, 7]);
    expect(started).toBe(1);
    expect(map.size).toBe(0); // removed after settling
  });

  it("clears a failed entry so the next caller can retry", async () => {
    const map = new InFlightMap<string, number>();
    let calls = 0;
    const flaky = () => {
      calls++;
      return calls === 1
        ? Promise.reject(new Error("boom"))
        : Promise.resolve(42);
    };
    await expect(map.run("k", flaky)).rejects.toThrow("boom");
    expect(map.size).toBe(0);
    expect(await map.run("k", flaky)).toBe(42);
    expect(calls).toBe(2);
  });
});

describe("HealthGate", () => {
  it("memoises a healthy verdict for the TTL and dedupes concurrent probes", async () => {
    const gate = new HealthGate(1000);
    let probes = 0;
    const probe = async () => {
      probes++;
      return true;
    };

    const results = await Promise.all([
      gate.ensure("lt", probe),
      gate.ensure("lt", probe),
      gate.ensure("lt", probe),
    ]);
    expect(results).toEqual([true, true, true]);
    expect(probes).toBe(1); // deduped

    expect(await gate.ensure("lt", probe)).toBe(true);
    expect(probes).toBe(1); // memoised within TTL

    gate.invalidate();
    expect(await gate.ensure("lt", probe)).toBe(true);
    expect(probes).toBe(2); // re-probed after invalidation
  });

  it("does not memoise an unhealthy verdict across sequential calls", async () => {
    const gate = new HealthGate(1000);
    expect(await gate.ensure("lt", async () => false)).toBe(false);
    // A false verdict is never cached, so the next call probes again.
    expect(await gate.ensure("lt", async () => true)).toBe(true);
  });
});
