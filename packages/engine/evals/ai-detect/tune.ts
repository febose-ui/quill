/**
 * Tune the detector's weights, bias and slope on the TUNING split only, by
 * coordinate ascent: maximize accuracy at the 0.5 threshold subject to a
 * hard false-positive-rate cap on human items. Deterministic. The result is
 * printed as constants to transcribe into src/ai-detection/detector.ts; the
 * frozen split is never consulted here (it gates regressions in tests).
 *
 *   npx tsx evals/ai-detect/tune.ts
 */
import { buildDataset, splitOf } from "./harness.js";
import {
  DETECTOR_BIAS,
  DETECTOR_SLOPE,
  DETECTOR_WEIGHTS,
  scoreParts,
} from "../../src/ai-detection/detector.js";

const FPR_CAP = 0.06;
const tuning = buildDataset().filter((d) => splitOf(d.id) === "tuning");

type Row = { ai: boolean; net: number | null };

// Precompute each item's feature parts once; the tuner only recombines.
const rows: Array<{ item: (typeof tuning)[number]; parts: ReturnType<typeof scoreParts> }> = tuning.map((item) => ({
  item,
  parts: scoreParts(item.text),
}));

function likelihoodOf(parts: ReturnType<typeof scoreParts>, weights: Record<string, number>, bias: number, slope: number): number {
  if (!parts) return 0;
  let net = bias;
  for (const s of parts.ai) net += (weights[s.id] ?? 0.5) * s.value;
  for (const s of parts.human) net -= (weights[s.id] ?? 0.5) * s.value;
  return Math.min(0.97, Math.max(0.01, 1 / (1 + Math.exp(-slope * net))));
}

type Result = { accuracy: number; recall: number; fpr: number; recallMedium: number; fprMedium: number; fprHigh: number };

function evaluate(weights: Record<string, number>, bias: number, slope: number): Result {
  let correct = 0;
  let aiFlagged = 0;
  let humanFlagged = 0;
  let aiMedium = 0;
  let humanMedium = 0;
  let humanHigh = 0;
  let aiTotal = 0;
  let humanTotal = 0;
  for (const { item, parts } of rows) {
    const p = likelihoodOf(parts, weights, bias, slope);
    const flagged = p >= 0.5;
    if (flagged === item.ai) correct++;
    if (item.ai) {
      aiTotal++;
      if (flagged) aiFlagged++;
      if (p >= 0.4) aiMedium++;
    } else {
      humanTotal++;
      if (flagged) humanFlagged++;
      if (p >= 0.4) humanMedium++;
      if (p >= 0.7) humanHigh++;
    }
  }
  return {
    accuracy: correct / rows.length,
    recall: aiFlagged / Math.max(1, aiTotal),
    fpr: humanFlagged / Math.max(1, humanTotal),
    recallMedium: aiMedium / Math.max(1, aiTotal),
    fprMedium: humanMedium / Math.max(1, humanTotal),
    fprHigh: humanHigh / Math.max(1, humanTotal),
  };
}

function objective(r: Result): number {
  // Product requirements for the fast lane:
  //  - NEVER put human writing in the "high" band (that is the loud verdict).
  //  - keep the hard "flagged" FPR low.
  //  - otherwise maximize AI recall in the "worth a look" (>= 0.4) band.
  if (r.fprHigh > 0) return -1 - r.fprHigh;
  if (r.fpr > FPR_CAP) return -r.fpr;
  return r.recallMedium + r.recall * 0.5 - r.fprMedium * 1.5;
}

const weights = { ...DETECTOR_WEIGHTS };
let bias = DETECTOR_BIAS;
let slope = DETECTOR_SLOPE;

/** Human-direction features keep a protective floor; every weight is capped. */
const FLOORS: Record<string, number> = {
  typos: 0.8,
  contractions: 0.3,
  burstiness: 0.5,
  slang: 0.5,
};
const CAP = 1.6;

const legal = (key: string, value: number): boolean =>
  value >= (FLOORS[key] ?? 0) && value <= CAP;

// The committed starting point must itself be legal.
for (const key of Object.keys(weights)) {
  if (!legal(key, weights[key])) {
    weights[key] = Math.min(CAP, Math.max(FLOORS[key] ?? 0, weights[key]));
  }
}
let best = evaluate(weights, bias, slope);
let bestObj = objective(best);
let bestWeights = { ...weights };
let bestBias = bias;
let bestSlope = slope;

const trySet = (w: Record<string, number>, b: number, s: number): boolean => {
  const r = evaluate(w, b, s);
  const obj = objective(r);
  if (obj > bestObj + 1e-6) {
    bestObj = obj;
    best = r;
    bestWeights = { ...w };
    bestBias = b;
    bestSlope = s;
    return true;
  }
  return false;
};

const weightGrid = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.2, 1.3, 1.45, 1.6];
const biasGrid = [-1.6, -1.4, -1.2, -1.05, -0.9, -0.75, -0.6, -0.45, -0.3, -0.15];
const slopeGrid = [2.2, 2.7, 3.2, 3.8, 4.5, 5.5];

let pass = 0;
let moved = true;
while (moved && pass < 8) {
  moved = false;
  pass++;
  for (const key of Object.keys(weights)) {
    for (const candidate of weightGrid) {
      if (!legal(key, candidate)) continue;
      const next = { ...bestWeights, [key]: candidate };
      if (trySet(next, bestBias, bestSlope)) moved = true;
    }
  }
  for (const b of biasGrid) {
    if (trySet(bestWeights, b, bestSlope)) moved = true;
  }
  for (const s of slopeGrid) {
    if (trySet(bestWeights, bestBias, s)) moved = true;
  }
}

console.log(`\n[tune] pass ${pass}, objective ${bestObj.toFixed(4)}`);
console.log(
  `[tune] tuning: accuracy ${(best.accuracy * 100).toFixed(1)}%  recall@0.5 ${(best.recall * 100).toFixed(1)}%  FPR@0.5 ${(best.fpr * 100).toFixed(1)}%  recall@0.4 ${(best.recallMedium * 100).toFixed(1)}%  FPR@0.4 ${(best.fprMedium * 100).toFixed(1)}%  FPR@0.7 ${(best.fprHigh * 100).toFixed(1)}%`,
);
console.log(`\n[tune] transcribe into DETECTOR_WEIGHTS / _BIAS / _SLOPE:\n`);
console.log("export const DETECTOR_WEIGHTS: Record<string, number> = {");
for (const [key, value] of Object.entries(bestWeights)) {
  console.log(`  "${key}": ${value},`);
}
console.log(`};`);
console.log(`export const DETECTOR_BIAS = ${bestBias};`);
console.log(`export const DETECTOR_SLOPE = ${bestSlope};`);
