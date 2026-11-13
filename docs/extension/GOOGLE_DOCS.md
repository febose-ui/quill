# Quill in Google Docs

Google Docs paints the document on `<canvas>`. There is no editable DOM text for Quill to underline, so in Docs
(`docs.google.com/document/*`, top frame only) Quill runs a **sidebar mode** instead of inline underlines:

- it reads the document text,
- checks it with the engine (`/check/fast`, then `/check`) whenever the text changes,
- shows every suggestion, the score, tone and stats in the **side panel** (Alt+Shift+Q, or click the badge),
- applies a fix by **selecting the original words with Docs' own Find and pasting the replacement**.

The code is `packages/extension/src/content/gdocs/`. Every Docs selector and timing value is in `selectors.ts`, so
when Docs changes its markup that is the one file to update.

## Verified vs. not verified

**Verified:** everything below against `test/fixtures/gdocs.html`, a fake Docs editor served at the real
`https://docs.google.com/document/d/TESTDOC/edit` URL. It reproduces the parts of Docs Quill depends on: canvas
rendering, the hidden text-event iframe, the Find bar with its "2 of 3" counter, the Edit menu's Find and replace
dialog, read-only documents, and the export endpoint. `test/e2e/gdocs.spec.ts` has 8 tests: all 8 pass against the
mock engine, and 7 pass against the real engine (the Fix-all test asserts the mock's exact suggestion lists, so it is
skipped there).

**Not verified against live Google Docs.** This environment has no signed-in Google session, so the extension has
never run on the real Docs app. The selectors and event sequences follow Docs' publicly observable structure, but
Docs is a closed app that changes without notice. This is listed under "Needs owner" in `docs/STATUS-extension.md`:
open a real document once and run through the checklist at the end of this file.

## Reading the document (tried in this order)

| # | Source | When it works | Side panel shows |
|---|---|---|---|
| a | **Accessibility layer** in the page DOM: the "annotated canvas" SVG (`g[role=paragraph]` with `rect[aria-label]` text runs) or Docs' legacy HTML renderer (`.kix-paragraphrenderer`, `.kix-lineview`) | Only when Docs renders it. Docs turns the annotated canvas on for screen readers and for a short list of extensions it has allow-listed. Quill is not on that list, so expect this **not** to be available on a normal setup. | "Page text (Docs accessibility layer)" / "(Docs HTML layout)" |
| b | **The document's own text export** (`/document/d/<id>/export?format=txt`, same-origin, with your cookies) | Any document you are allowed to download, i.e. your own documents and anything shared with you as editor/commenter, or as viewer when downloading isn't disabled. It returns the **last autosaved** text, usually a few seconds behind your typing. Quill polls it every 2 s while you are typing and for 15 s after, then every 30 s while the tab is focused. | "Saved document text (export)" |
| c | **Your selection.** When you select text, Docs copies it into its hidden text-event iframe (that's how copy works), and Quill reads it from there | Whenever text is selected, including view-only documents that block export | "Selected text only" |

If none of these work (signed out, export disabled and nothing selected), the side panel says so and asks you to
select the text you want checked.

Very long documents: the first 60,000 characters are checked (`MAX_CHECK_CHARS`); the panel says when that happened.

## Applying a fix

1. Re-read the document and find where the suggestion's words are now (`relocate`), so edits made since the check
   don't misplace the fix.
2. Open Find: first Ctrl/Cmd+F sent to Docs' text-event iframe. If no Find bar appears within 1.2 s, open
   **Edit → Find and replace** through the menu.
3. Select the right occurrence. If the word appears more than once, search for it and press "next" until the counter
   says the right "n of N". The total must match Quill's own count, otherwise Quill doesn't trust it. When that isn't
   possible, Quill searches for a wider phrase around the words that is unique in the document (up to 6 candidates,
   smallest first) and replaces the whole phrase with the same phrase containing the fix.
4. Close Find. Docs leaves the match selected. Quill confirms the selection through the text-event iframe's
   selection mirror before typing anything. If it can't confirm, it stops.
5. Insert the replacement as a `paste` event into the text-event iframe, falling back to `execCommand("insertText")`.
   It goes through Docs' own input handling, so **Docs' undo (Ctrl/Cmd+Z) works**.
6. Verify by re-reading the document (page text or export) and checking that exactly that range changed.

If any step fails, nothing is typed. Quill copies the fixed text to the clipboard and tells you what to do, e.g.
"the text is copied, paste it over the highlighted words". On read-only documents the fix is reported as not applied
and the document is untouched.

**Fix all** applies a category's fixes one after another with the same steps, re-reading the document and
re-locating each one before it is applied. If some fail, the panel says how many were fixed and why the first one
failed. **Dismiss** and **Add to dictionary** work as on any other site. Dismissals are remembered by the words and
their surroundings, so they survive edits elsewhere in the document.

Clicking a suggestion in the side panel selects it in the document (the same Find steps, without inserting).

## What doesn't work in Docs

- **No inline underlines or hover cards.** Docs draws on canvas, and Quill doesn't overlay the canvas (that would mean
  re-implementing Docs' layout). Use the side panel. A small badge near the bottom-right corner of the page shows
  the issue count in the category colours and opens the panel.
- **No "Rewrite with AI" selection toolbar** and no reply pill in Docs: the selection lives on the canvas. The side
  panel's commands for reading the selection and inserting text work in Docs, but the panel has no rewrite UI yet.
- **Suggestions lag a few seconds behind typing** when the text comes from the export (it's autosave-based).
- **Find/paste automation may be blocked.** If a future Docs build ignores synthetic Ctrl+F or paste events, applying
  falls back to "copied, paste it yourself". Reading and checking still work.
- **Only the top frame acts.** The content script also loads in Docs' hidden text-event iframe (`about:blank`). It
  recognises that frame (`isGoogleDocsChildFrame` in `src/content/context.ts`) and starts nothing there, so
  keystrokes in Docs' hidden input box are never sent to the engine. Child frames also stay silent on panel commands
  they can't handle, so a `chrome.tabs.sendMessage` without `frameId` gets the top frame's answer (covered in e2e).

## Checking it on the real Docs (owner, once)

1. Load the extension (see `INSTALL.md`), start the engine, and open one of your own documents with a typo
   ("teh", "recieve").
2. Press Alt+Shift+Q. The panel should list the typo and show the source as "Saved document text (export)" (or
   "accessibility layer" if Docs exposes it).
3. Click **Accept** on the typo. The word should change in the document, and Ctrl/Cmd+Z should undo it.
4. If step 2 shows "Quill can't read this document", or step 3 says "Couldn't apply automatically", note the message
   and update the selector or timing in `src/content/gdocs/selectors.ts`.
