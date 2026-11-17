import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HELDOUT_V2 } from "../evals/heldout-v2/index.js";
import { DATASET_SHA256, DATASET_VERSION } from "../evals/heldout-v2/meta.js";
import type { V2Item } from "../evals/heldout-v2/types.js";

/** Canonical representation: stable id order, only the frozen fields. */
export function canonical(items: readonly V2Item[]): string {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(
    sorted.map((item) => ({
      id: item.id,
      register: item.register,
      language: item.language,
      text: item.text,
      errors: item.errors.map((e) => ({
        start: e.start,
        end: e.end,
        wrong: e.wrong,
        fix: e.fix,
        category: e.category,
      })),
    })),
  );
}

export function datasetHash(items: readonly V2Item[]): string {
  return createHash("sha256").update(canonical(items)).digest("hex");
}

describe("held-out v2 freeze", () => {
  it("has the expected size and a unique id for every item", () => {
    expect(HELDOUT_V2).toHaveLength(200);
    expect(new Set(HELDOUT_V2.map((item) => item.id)).size).toBe(200);
  });

  it("keeps every labelled offset consistent with its text", () => {
    for (const item of HELDOUT_V2) {
      for (const error of item.errors) {
        expect(item.text.slice(error.start, error.end)).toBe(error.wrong);
        expect(error.start).toBeLessThan(error.end);
      }
      expect(item.clean).toBe(item.errors.length === 0);
    }
  });

  it("has not been changed without a version bump and hash update", () => {
    expect(DATASET_VERSION).toBeGreaterThan(0);
    expect(datasetHash(HELDOUT_V2)).toBe(DATASET_SHA256);
  });
});
