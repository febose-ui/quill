/**
 * Small, dependency-free caches used by the engine's fast check path.
 *
 * These are internal only: no HTTP field or response shape depends on them.
 * Keeping them in their own module makes their behaviour directly testable
 * (see tests/perf-cache.test.ts).
 */

/** Bounded LRU map with hit/miss/eviction counters. */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(private readonly max = 1000) {}

  get(key: K): V | undefined {
    if (!this.map.has(key)) {
      this.misses++;
      return undefined;
    }
    const value = this.map.get(key) as V;
    // Move to the most-recently-used end.
    this.map.delete(key);
    this.map.set(key, value);
    this.hits++;
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
        this.evictions++;
      }
    }
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  getStats(): { hits: number; misses: number; evictions: number; size: number } {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      size: this.map.size,
    };
  }

  resetStats(): void {
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }
}

/**
 * Collapses concurrent identical async operations onto a single in-flight
 * promise. The entry is removed once it settles (only if it is still the same
 * promise, so a newer operation is never evicted by an older one).
 */
export class InFlightMap<K, V> {
  private readonly pending = new Map<K, Promise<V>>();

  async run(key: K, work: () => Promise<V>): Promise<V> {
    const existing = this.pending.get(key);
    if (existing) return existing;

    let promise!: Promise<V>;
    promise = work().finally(() => {
      if (this.pending.get(key) === promise) this.pending.delete(key);
    });
    this.pending.set(key, promise);
    return promise;
  }

  get size(): number {
    return this.pending.size;
  }

  clear(): void {
    this.pending.clear();
  }
}

/**
 * Memoises a short-lived "healthy" verdict so every check does not pay for a
 * fresh LanguageTool /v2/languages round-trip. Concurrent probes for the same
 * key are deduplicated through an InFlightMap.
 */
export class HealthGate {
  private healthy = false;
  private checkedAt = 0;
  private readonly probes = new InFlightMap<string, boolean>();

  constructor(private readonly ttlMs = 1500) {}

  async ensure<K>(key: K, probe: () => Promise<boolean>): Promise<boolean> {
    const now = Date.now();
    if (this.healthy && now - this.checkedAt < this.ttlMs) return true;
    return this.probes.run(String(key), async () => {
      const ok = await probe();
      this.healthy = ok;
      this.checkedAt = Date.now();
      return ok;
    });
  }

  markHealthy(): void {
    this.healthy = true;
    this.checkedAt = Date.now();
  }

  invalidate(): void {
    this.healthy = false;
    this.checkedAt = 0;
  }
}
