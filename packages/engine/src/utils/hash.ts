import { createHash } from "node:crypto";

export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function suggestionId(
  start: number,
  end: number,
  original: string,
  firstReplacement: string | undefined,
): string {
  const payload = `${start}:${end}:${original}:${firstReplacement ?? ""}`;
  return sha256(payload).slice(0, 16);
}
