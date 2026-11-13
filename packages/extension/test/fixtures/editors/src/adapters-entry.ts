// In-page test bundle: exposes the real adapters to the MAIN world so e2e tests
// can drive them against real editors (window.__quillAdapters).
import { createAdapter, editableRoot, isExcluded } from "../../../../src/content/adapters/fields";
import { buildTextModel, offsetOf, pointAt, rectsFor } from "../../../../src/content/adapters/textModel";
import { diffText, shiftSuggestions } from "../../../../src/content/adapters/diff";

declare global {
  interface Window { __quillAdapters: unknown }
}

window.__quillAdapters = { createAdapter, editableRoot, isExcluded, buildTextModel, offsetOf, pointAt, rectsFor, diffText, shiftSuggestions };
