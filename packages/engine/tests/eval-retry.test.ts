import { expect, it } from "vitest";
import { retryUpstream } from "../evals/heldout-v2/retry.js";
it("counts a transient upstream failure separately from a successful result", async () => {
  const stats = { failures: 0, retries: 0 };
  let calls = 0;
  expect(
    await retryUpstream(async () => {
      if (++calls === 1) throw new Error("private detail");
      return ["ok"];
    }, stats),
  ).toEqual(["ok"]);
  expect(stats).toEqual({ failures: 1, retries: 1 });
});
it("caps retries and surfaces a sanitized failure instead of an empty success", async () => {
  const stats = { failures: 0, retries: 0 };
  await expect(
    retryUpstream(async () => {
      throw new Error("private detail");
    }, stats),
  ).rejects.toThrow("Upstream request failed after 3 attempts");
  expect(stats).toEqual({ failures: 3, retries: 2 });
});
