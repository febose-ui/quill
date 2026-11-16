# Quill v2 — Polish checklist

This is a concrete, reviewable checklist for the launch polish pass. Every item
is something a reviewer can verify by inspection or by running a check locally.
Quill is local-only and rule-based; nothing here should introduce a network call,
a model, or telemetry.

## Accessibility

- [ ] Underline overlays are `pointer-events:none` and never modify the user's
      text, so keyboard, IME, and screen-reader editing is unaffected
      (`apps/extension/content`).
- [ ] Suggestion cards are reachable by keyboard: focus can move into a card,
      and **Escape** dismisses it (`apps/extension/cards`).
- [ ] Accept / Ignore / Add-to-dictionary actions are real `<button>` elements
      with discernible text (or `aria-label`), not click-only `<div>`s.
- [ ] Issue markers expose an accessible label describing the category and
      message, not colour alone; severity is also conveyed in text.
- [ ] Colour choices for errors, warnings, and suggestions meet WCAG AA
      contrast (4.5:1 for text, 3:1 for UI components) against every surface.
- [ ] The popup and options pages are fully operable by keyboard with a visible
      focus indicator and a logical tab order (`apps/extension/popup`).
- [ ] Form controls (locale, check toggles, personal dictionary) have associated
      labels and expose their state to assistive technology.
- [ ] The Mac results panel renders issues grouped by category with text labels
      and an explicit "AI not connected" state (`apps/mac/ui`).
- [ ] No information is conveyed by colour, icon, or sound alone.
- [ ] Respect `prefers-reduced-motion` for any card/marker transitions.
- [ ] Text remains legible at 200% zoom and with the OS font size increased.

## Performance

- [ ] Checking is debounced (~120 ms) and the newest request wins; no stale
      result can overwrite a current one (`packages/core/cache`).
- [ ] Results are cached by text, and an unchanged prefix is not re-checked on
      each keystroke.
- [ ] `clear()`/`dispose()` cancel pending timers so no work continues after a
      editor is closed or a checker is torn down.
- [ ] Only the active editor is observed; observers are disconnected with
      `disconnect()` and do not accumulate on navigation (Gmail/GDocs flows).
- [ ] Dictionaries are loaded once from bundled assets and the speller instance
      is reused, not recreated per check (`packages/core/spell`).
- [ ] Rule evaluation is O(n) in the text length per check where practical, and
      the rule engine resolves overlaps deterministically without mutating the
      input (`packages/core/grammar/engine`).
- [ ] Overlay decoration work is bounded to the visible viewport and does not
      force synchronous layout on every keystroke.
- [ ] The extension background worker stays event-driven (`chrome.runtime`
      messaging only) and does no polling.
- [ ] A large-document smoke test (several thousand words) completes within an
      acceptable interactive budget with no visible jank.

## Privacy

- [ ] No `fetch`, `XMLHttpRequest`, `WebSocket`, `axios`, or `fetch` to
      `localhost` anywhere in shipped source (tests excluded). Enforced by the
      guardrail in `packages/core/audit` and by code review.
- [ ] No remote fonts, scripts, styles, or images; all assets are bundled.
- [ ] No telemetry, analytics, crash reporting, cookies, or trackers.
- [ ] The MV3 manifest declares no host permissions and no external network
      endpoints (`apps/extension/manifest.json`).
- [ ] No AI or language-model SDK/runtime is imported; the only seam is
      `packages/core/ai/Provider.ts`, whose `NullProvider` returns
      "AI not connected". Every AI surface shows that literal string.
- [ ] Settings and the personal dictionary are stored only locally
      (`chrome.storage` for the extension, local application storage for the
      Mac app) and are never uploaded.
- [ ] Text is read only from the active editor on the device and is never sent
      anywhere or retained beyond the active check.
- [ ] The Swift helper speaks newline-delimited JSON only on stdin/stdout and
      makes no network calls (`apps/mac/selection`).
- [ ] The privacy page (`docs/PRIVACY.md`) matches the implemented behaviour;
      re-read it after any storage or permission change.
- [ ] No secrets, tokens, or API keys are present in the repo or committed.

## Verification

- [ ] `pnpm install --offline` then `pnpm check` pass (typecheck, lint, tests).
- [ ] Every non-trivial change has a colocated `*.test.ts(x)`; DOM tests use the
      `// @vitest-environment happy-dom` docblock.
- [ ] Reviewed with the offline build loaded in a clean browser profile and, for
      the desktop app, with network access disabled.
