/**
 * @quill/core/tone — offline, deterministic tone detection.
 *
 * Public API (per SPEC §9.3):
 *   detectTone(text): ToneResult
 *
 * Uses only local word lists and punctuation heuristics. No model, no network.
 */

export { detectTone } from './detect';
