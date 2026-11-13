// Minimal in-memory `chrome` for unit tests (storage.local, runtime messaging stubs).
import { vi } from "vitest";

type Listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void;

function makeChrome() {
  let store: Record<string, unknown> = {};
  const listeners = new Set<Listener>();
  const local = {
    async get(keys?: string | string[] | null) {
      if (keys == null) return structuredClone(store);
      const ks = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of ks) if (k in store) out[k] = structuredClone(store[k]);
      return out;
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: store[k], newValue: structuredClone(v) };
        store[k] = structuredClone(v);
      }
      for (const l of listeners) l(changes, "local");
    },
    async remove(k: string) { delete store[k]; },
    async clear() { store = {}; },
  };
  return {
    storage: {
      local,
      onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    },
    runtime: {
      sendMessage: vi.fn(async () => undefined),
      connect: vi.fn(),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
    tabs: { query: vi.fn(async () => []), sendMessage: vi.fn(async () => undefined), onActivated: { addListener: vi.fn() } },
    commands: { getAll: vi.fn(async () => []) },
    __reset() { store = {}; listeners.clear(); },
  };
}

(globalThis as unknown as { chrome: unknown }).chrome = makeChrome();
