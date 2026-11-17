import { CLEAN } from "./clean.js";
import { MISTAKES_A } from "./mistakes-a.js";
import { MISTAKES_B } from "./mistakes-b.js";
import type { V2Item } from "./types.js";

export const HELDOUT_V2: V2Item[] = [...MISTAKES_A, ...MISTAKES_B, ...CLEAN];
export const HELDOUT_V2_MISTAKES: V2Item[] = [...MISTAKES_A, ...MISTAKES_B];
export const HELDOUT_V2_CLEAN: V2Item[] = CLEAN;

export * from "./types.js";
