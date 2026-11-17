# Site adapters (Quill v2 content scripts)

This document describes the editable-field adapters used by the content layer,
the invariants every adapter must hold, and the defects fixed by the
**Site adapters** lane. It is a design/verification record, not a user guide.

## Adapters at a glance

| Adapter                                    | Detection                                                                                                                                 | Text source                                                         | Fix path                                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plain textarea / input                     | `HTMLTextAreaElement`, `HTMLInputElement` (`content/fields.ts`)                                                                           | `.value`                                                            | Native `insertText` when available; otherwise native value setter + `input`                                                                       |
| Gmail compose                              | `div[aria-label="Message Body"]`, `.ark-apa-container`, or multiline textbox role on a Gmail host (`gmail/detect.ts`, `gmail/observe.ts`) | `textContent` of the marked editable body                           | Same safe edit path; the observer feeds `registerEditor()`                                                                                        |
| Notion-style / Outlook-web contenteditable | any real `[contenteditable]` (`content/fields.ts`)                                                                                        | `textContent` of the outer editable root                            | Same safe edit path, with structure-preserving piecewise replacement                                                                              |
| Google Docs                                | top document frame only (`gdocs/detect.ts`)                                                                                               | accessibility DOM copy, else the selection mirror (`gdocs/text.ts`) | Side-panel plan; synthetic insert only when the selection matches the issue, otherwise copy-and-paste (`gdocs/apply.ts`, `content/gdocsPanel.ts`) |

Google Docs is deliberately **not** an inline-underlines adapter: Docs paints
glyphs onto canvas, so there are no DOM ranges to measure. See
`docs/DECISIONS.md` for the reasoning.

## Invariants

1. Overlays and their underline children are `pointer-events: none` and live in
   a separate DOM layer. Measuring text never mutates the user's text.
2. The only permitted text mutation is an **explicit accepted fix**, and only
   after `text.slice(start, end) === issue.original` has been verified again at
   the moment of the edit.
3. An accepted fix uses the browser's native `execCommand('insertText', …)`
   where available so the edit lands on the native undo stack. The fallback
   path fires exactly one `input` event and preserves caret/selection.
4. Underline geometry is re-measured (not just translated) on internal scroll,
   window scroll/resize and browser zoom (`visualViewport` resize), and is
   clipped to the field box.
5. No network, no model/AI SDK. The only AI-facing label is `AI not connected`.

## Defects fixed in this lane

### 1. Textarea underlines measured from the wrong origin

`measureTextarea()` used a measuring mirror positioned at `left:-9999px; top:0`
while `toLocalRect()` subtracted the field's viewport rect. In a real browser
that put every textarea underline roughly 10,000 px to the left and offset by
the field's document-y — the classic "underlines drift on scroll" report. The
mirror is now placed at the field's **document** position
(`fieldRect.left + scrollX`, `fieldRect.top + scrollY`), so the subtraction
yields correct field-local coordinates at any scroll position.

Test: `adapters-geometry.test.ts` →
`measures against the field origin, not an off-screen mirror` and
`keeps underlines aligned after an internal textarea scroll`.

### 2. Scrolled-out underlines painted over other page content

The overlay layer used `overflow: visible`, so underlines for text scrolled out
of a long field were painted outside the field's box. The overlay is now
clipped (`overflow: hidden`).

Test: `adapters-geometry.test.ts` →
`clips underlines to the field so scrolled-out text cannot paint over the page`.

### 3. Browser zoom did not trigger re-measurement

Desktop browser zoom fires a `resize` on `window.visualViewport`, not always on
`window`. The controller now listens to `visualViewport` resize too and
re-runs the stored decoration plans.

Test: `adapters-geometry.test.ts` →
`re-measures on browser zoom via the visual viewport resize event` (plus the
existing window-resize and internal-scroll coverage).

### 4. Caret and selection lost after an accepted fix

Both the text-control and contenteditable edit paths replaced the whole value
(or deleted/inserted a DOM range) without restoring the user's caret. They now
capture the selection before editing and restore it at the offset adjusted by
the replacement's length delta.

Tests: `adapters-fixes.test.ts` →
`keeps the caret at the same absolute position after a length-neutral fix`,
`shifts a caret after the fix by the length delta`,
`preserves a non-collapsed selection that sits on the fixed word`,
`keeps the caret at the adjusted offset and fires exactly one input event`.

### 5. Native undo stack bypassed by accepted fixes

The old paths wrote `.value` / DOM ranges directly, which browsers do not
record as undoable user edits. An accepted fix now prefers
`document.execCommand('insertText', false, value)` after selecting the exact
range; the non-native fallback is used only where no `execCommand` exists. The
native path does not emit a second synthetic `input` event.

Test: `adapters-fixes.test.ts` →
`uses the native insert command (undo stack) when the browser provides one`.

### 6. Text/DOM corruption in nested and long documents

A DOM range spanning more than one text node was collapsed with
`deleteContents()` + `insertNode()`, which re-parented the replacement into the
editor root and dropped the surrounding block structure (fatal for Notion /
Outlook block editors and for long documents). The fallback edit is now
piecewise: the first covered text node receives the replacement, the last is
truncated, and any intermediate text nodes are cleared — element structure is
never re-parented.

Tests: `adapters-fixes.test.ts` →
`replaces inside a nested block without flattening the surrounding DOM`,
`does not corrupt structure when an issue spans two block elements`,
`leaves a long document byte-for-byte intact apart from the accepted fix`.

### 7. Non-editable Gmail compose markers registered as editors

`findComposeEditors()` returned a bare `.ark-apa-container` or a static
`[aria-label="Message Body"]` div as an editor when it had no editable child.
The controller could then underline, check and "fix" a read-only element. The
helper now only returns elements that are actually editable.

Tests: `adapters-sites.test.ts` →
`does not treat a non-editable compose marker as a usable editor` and
`does not treat a static Message Body label as a usable editor`.

### 8. Google Docs synthetic insert could type over the wrong text

`defaultDocsInputDriver()` inserted the replacement into Docs' hidden input
sink without checking what was selected, so a stale caret could corrupt text
elsewhere in the document. It now requires the frame selection to equal the
planned `query` (case-insensitively) before calling `execCommand`; otherwise it
returns `false` and `applyFixWithFallback()` uses the clipboard/manual-paste
safety net.

Tests: `adapters-sites.test.ts` →
`refuses a synthetic insert when the current selection is not the planned query`,
`inserts through Docs input path only when the selected text matches the issue`,
`falls back to copy-and-paste (never blind typing) when the guard blocks`.

## Verification

All tests are Vitest + happy-dom, fully offline. The geometry tests install an
explicit local geometry model (stubbed field rect, window scroll, and a mirror
client rect derived from the assigned mirror position) because happy-dom has no
layout engine. Run:

```
pnpm vitest run apps/extension/e2e/adapters-
```

## Owner section — live-site checks needing the owner's accounts

These checks could **not** be performed in this lane: no signed-in browser
session was available. They require the owner to verify manually in a real
browser:

- **Gmail** (`mail.google.com`): open two compose windows, type an issue, accept
  a fix with the caret mid-sentence, confirm Ctrl/Cmd+Z undoes only that fix and
  that the caret stays put. Close one compose mid-check and confirm no overlay
  is left behind.
- **Google Docs** (`docs.google.com/document/d/…`): with a long document, select
  a misspelling, use the panel Fix button, and confirm the clipboard hint appears
  unless the Find selection exactly matches the planned query; paste manually
  and confirm surrounding text is unchanged.
- **Notion** and **Outlook web**: type into the rich editor, accept a fix whose
  range crosses a block/line boundary, and confirm the block layout and undo
  history survive a reload/autosave round trip.
- **Zoom / scroll**: at 150% and 200% browser zoom, scroll a long textarea and
  a contenteditable, and confirm underlines stay glued to their words and
  scrolled-out words are clipped.
