EXTENSION DONE

# STATUS — EXTENSION

Last update: 2026-12-26. The dated sections are newest-first; earlier
measurements are retained as history.

## 2026-12-26 — Undo all, working switches, state per tab

Branch `quill/8h-loop-20261225`, base `9db631c`.

- **Undo all** after Fix all and Accept all, for 20 seconds, in one click. It
  refuses when the text has changed since. It also works in Google Docs mode, by
  finding and replacing each fix again; checked against simulated Docs pages
  (three ways of reading the document), not a real document.
- **Offline extension:** the spelling, grammar, style and underline switches now
  take effect and re-check the active field. Ignores, pending checks and word
  counts are kept per tab.
- **Offline spelling:** names, accented words, links, addresses, code and lines
  in other languages are no longer flagged. A probe of 50 correct English
  sentences and one Portuguese one went from 39 flags to none. "Teh" now offers "The" first; it was never offered.
- **Mac shell:** the global shortcut now reaches the window. Not run on a Mac;
  see `docs/VERIFY-BUGFIXES.md`.
- Every browser spec now fails on a console error or uncaught error in a page,
  content script or the service worker. The full mock suite passes with it on:
  264 passed, 11 skipped.
- `pnpm audit` and `npm audit` report 0 advisories.

`pnpm check` 78 files / 919 tests pass; both headless smokes pass. Playwright on
the real engine: 184 passed, 81 skipped, 10 failed. All 10 are rewrite and reply
tests that need the model proxy, and the same 10 failed on the base commit.

### Accessibility

`test/e2e/a11y.spec.ts` scans the side panel, popup, settings, suggestion card
and rewrite panel with axe-core (WCAG A/AA and best practice), light and dark,
plus the side panel and popup with the engine down. It found, and this fixes:

- small grey text, filled buttons and score numbers below 4.5:1. Filled buttons
  now use `--q-primary` and `--q-on-primary`; inside web pages, dark mode had
  white text on bright green. Scores are plain text; the bar or ring keeps the
  colour;
- suggestion and snippet lists marked up wrongly, no main heading in the side
  panel or settings, an empty readability meter, and start commands in the side
  panel that could only be scrolled with a mouse (they now wrap).

Not covered: the count badges, which are white on the category colour, were not
measured. No screen reader was used.

### Side panel: layout, keyboard, engine restarts

- At normal panel widths the labels in the suggestion toolbar were cut off and
  scores sat under their bars. `panel-layout.spec.ts` checks 300 to 520 px.
- Accepting with the keyboard, or "Fix all", could drop focus to the top of the
  page. It now moves to the next card, or to the tab when none are left
  (`useKeepFocus`, `panel-keyboard.spec.ts`).
- Engine stopped and restarted under an open panel: suggestions stay until the
  next check, then the offline card shows; it recovered by itself within 13
  seconds of the restart. Nothing needed changing.

### Underlines and restyled text

Underlines stayed where they were when a page changed a field's font, size,
letter spacing, alignment, direction, zoom or scale, and stayed visible over a
field hidden by `visibility` or `opacity`. A sample of up to 20 underlines per
field is now compared with the text once a second, 50 ms after a click, and when
a transition or animation ends (`geometry.spec.ts`). Typing in 2,000 words still
causes no long tasks.

### Fields in dialogs, popovers and full screen

Quill was invisible and could not be clicked for a field inside a modal
`<dialog>`, an open popover or a full-screen element, because the browser draws
those above everything else. Quill's root now moves into that element while it
holds the focus and returns to the page afterwards (`ui/root.ts`,
`top-layer.spec.ts`). Escape still closes Quill's panel before the dialog.

### The same in the offline extension

`apps/extension` draws its own underlines. They were off by the width of a text
box's border, far off when the page positions `<body>`, stayed behind when text
moved or was restyled, painted outside scroll containers and over hidden fields,
and could not be seen in dialogs. Fixed in `content/placement.ts` and
`content/overlay.ts`, which now look twice a second for moved text. The headless
smoke test measures this in a real browser, including Accept and Undo in a
dialog; it fails on the old code.

Undo after accepting a fix did nothing in the offline extension, from the card
or the side panel: the two sides disagreed about what the message carries, and
the fix was forgotten at the next check. The page now remembers its fixes. The
card also opens above the field when it would hang off the window.

Found by using every card and panel button in a real browser:

- "Ignore everywhere" on one misspelling switched off all spell checking, with
  no way back. It now covers that word only, spell checking returns where this
  had happened, and the settings page lists ignored suggestions with a "Show
  again" button.
- "Ignore" left the underline in place until the next edit.
- Deleting or correcting a word counted the whole text again in "Words today".
  Totals saved before this are not corrected.
- Dictionary words saved with a capital letter could not be removed.
- The score rings covered their own labels.

Offline style rules no longer flag ordinary uses such as "what kind of dog",
"speak clearly", "I believe you", "the very first" or "quite a while"
(`packages/core/grammar/rules/style-precision.test.ts`).

### Mac window and offline words (pass 2)

- Mac window: Apply on typed text changed the selection in another app instead of
  the box; failed writes were silent; Ignore came back on the next keystroke;
  readability was never filled in; added words were lost on quit. All fixed.
- Mac write-back names the text it expects to replace, and the helper refuses if
  the selection changed. The Swift side is **not compiled here** (needs Xcode).
- Offline checker accepts about 70 modern words ("ok", "wifi", "onboarding").

### Locked fields (pass 2)

- Both extensions leave a read-only or disabled field alone: no underlines, and
  Accept can no longer change its text. Underlines return when it is unlocked.
- `geometry.spec.ts` also covers fields a page moves, copies, re-inserts or
  refills. Mock Playwright: 303 passed, 11 skipped, 0 failed.

### Offline checker shares the engine's usage rules (pass 2)

- `packages/core/grammar/rules/usage.ts` runs the engine's 126 usage rules from
  the same file, so the offline extension and the Mac app catch "please advice
  me", "waiting you" and "I no the answer" with no engine running.
- No longer flagged: "Does he have", "make it have", "he and she are", "one of
  you is", "Your welcome was warm", "any advice you give", "to effect change".
- A misspelled and misused word ("fastly") is reported once.
- `basics.ts` adds 35 offline rules for what the engine gets from LanguageTool:
  a/an, verb forms after "did", "can" and "have", agreement, and common
  sound-alikes. In 1.1 million words of README text they flag 45 places, nearly
  all real a/an slips. Irregular verbs get the right fix ("teached" → "taught").
- Long documents: a 20,000-word check went from 3.0 s to 0.3 s. Every full stop
  used to re-read the whole text.
- A list's bullets are no longer called dashes, and "never ever" is left alone.

- Offline extension in long documents: all underlines are now measured in one
  pass. Before, each one laid out or re-read the whole text, so a 10,000-word
  rich editor with 627 underlines froze for about 0.8 s after each keystroke.
  In Chromium it now has no long tasks while typing, and first underlines went
  from 1.2 s to 0.4 s (textarea 2.0 s to 0.3 s).

- Main extension in long documents: past 400 suggestions in a field, only the
  underlines within a screen of view are kept in the page, and a text box only
  measures those. Typing 200 characters in a 10,000-word text box against the
  real engine went from 80 long tasks (longest 677 ms) to none; the rich editor
  also has none. `typing-smooth.spec.ts` now covers 10,000 words, and
  `geometry.spec.ts` checks the underlines at each scroll position.

- Offline extension: edits that send no `input` event are noticed. ProseMirror,
  Lexical, Slate and Draft.js handle Enter and undo themselves, which left every
  underline on the wrong words, and Draft.js lost them all after a paste. A page
  that empties its box after sending is also followed. Seen fixed in Chromium
  with the real libraries.
- `editor-underlines.spec.ts` runs the same edits (typing, new line, undo, redo,
  cut and paste) with the main extension in six kinds of editor; it already
  passed, and drawing never changed the editor's text.

- Offline extension, fixes in rich editors (`content/richEdit.ts`): Accept now
  waits for the editor to see the selection and offers it the correction, as the
  main extension does. Before, a fix in Draft.js could overwrite another line,
  and a fix in Slate showed on screen but never reached the editor's own text.
  `offline-editors.spec.ts` checks fixes, Undo, a new line and native undo in the
  real libraries; it needs the offline build and is skipped without it.
- Offline extension, whole-text rewrite from the panel: only the words that
  changed are replaced in a rich editor (`content/changes.ts`). Before, links,
  bold text and lists were lost, and Undo brought back plain text. When a rewrite
  adds or removes lines, the whole text is still replaced.
- Offline extension: one-line boxes people write in (a subject, a title) are now
  checked. Boxes for searching, names, addresses, codes and the like are not, and
  neither are code editors or fields marked `data-gramm="false"`.

- Main extension, AI rewrite of formatted text: each run of equal formatting is
  edited on its own (`splitByStyle`, `styleCuts`), so links, bold text and list
  items stay. Undoing it natively takes one press per edited run. Plain text is
  still one edit and one undo, and a rewrite that adds or removes lines still
  replaces the whole selection. Tested with the mock engine, not a real model.

- Offline checker: 14 more basic grammar rules ("If I would have known", "This
  books are", "Never I have seen", "He payed the bill"). They flag nothing in 1.1
  million words of README text. Of two lists of learner mistakes, 25 of 114 and
  22 of 105 went unflagged before these rules; the rules were chosen from those
  lists, so the drop says nothing about other text.

- Offline extension: text boxes in embedded frames (`all_frames`,
  `match_about_blank`) and in open web components are checked. Side-panel edits
  go only to the frame last written in; if the background worker has restarted
  since, they go to every frame, each of which still verifies the text first.
  Google Docs' own hidden frame is skipped. Covered by `offline-frames.spec.ts`.

- Offline extension: clicking an underlined word opens its card, and a card the
  person closes stays closed until they do that or move to another box. Before,
  it came back after the next keystroke and only ever began at the first issue.

- Offline side panel: it asks the page for its text when it opens, when the
  person changes tab and when its own box is emptied (new local message
  `GET_EDITOR_TEXT`); before, it stayed empty until the next keystroke. Fixes and
  rewrites of text typed into the panel now change that text; before, they were
  sent to the page. Covered by `offline-panel.spec.ts`; changing tab was not
  tried in a browser.

- Offline panel: the issue list comes right after the text, ahead of scores and
  goals; the panel is a `main` landmark; the popup says "AI not connected" once.

- Offline checker, false flags found with everyday sentences: acronyms (ASAP,
  UNICEF), "thank you very much", "how are things", "maybe later" and passives
  that describe a state or a plain fact ("was cancelled") are left alone. The
  sentences are now a test (`packages/core/engine/everyday.test.ts`).

- Offline checker, second batch (work email, academic, fiction, technical):
  short acronyms such as SSO and decimals such as "p = .24" are left alone. The
  sentences joined the everyday test.

- Offline passive-voice notes appear only when more than one passive per three
  sentences is found; an ordinary passive in a longer text is left alone.

- Offline checker shares 27 new usage rules (see STATUS-engine). "Is there going
  to be" is no longer corrected to "they're going", and fixes for "Their is" and
  "Their going" keep the capital letter.

- Main extension: Fix all and Undo all put the caret back where the writer was.
  Before, it stayed inside the first corrected word, so typing went on there.
  Checked by typing after each in nine editors (`undo-all.spec.ts`).

- Main extension: a click on a suggestion card that is fading out now counts,
  once. Any page scroll closes the card, and for 180 ms its buttons were visible
  but dead. This was also why the dialog specs failed now and then.

- Main extension: two pages saving settings at the same moment no longer lose
  one save. Saves run under a browser-wide lock and each write is read back,
  and a save that raced is merged again on top of the newer settings.
- Main extension: autocorrect and snippets now work in Slate during a fast burst
  with no pause between keys. Each keystroke is handled once Slate has finished
  and re-rendered, instead of in a timer that fired only after the burst.

- Offline readability: accented letters are read as the vowels they are, so
  "Café naïve résumé." scores 7 syllables, not 3 (R1-6 now closed).

- Main extension: the count badge's white number and icons now sit on darker
  shades of each category colour (contrast 5.1 to 6.4:1; they were 3.3 to 3.9:1
  for three categories and the offline state). Underlines keep the bright colours.
- Offline extension: the side panel follows a browser tab switch back and forth
  in a real browser. It now names the tab that became active instead of trusting
  the active-tab query, which returns the panel itself when the panel is a tab.

- Main extension: the popup limits itself to the window width, so a 300 or
  320 px window no longer scrolls it sideways. Axe on the main popup, options
  and side panel found no violations in light or dark.

- Main extension: the hover card says which suggestion you are on ("2 of 5")
  so Tab navigation shows where you are; nothing is added when there is one.

- Offline checker: "Word in all capitals" is quiet in sentences written wholly
  in capitals (legal notices, ALL-CAPS headings) and after labels such as
  "NOTE:".

- Offline extension: the popup's padding no longer pushes it past the window
  edge; it opens at 300 px and fits 300, 320 and 340 px without scrolling
  sideways (`offline-panel.spec.ts`).

- Site: command blocks on the install page can be scrolled with the keyboard
  (`tabindex="0"`); axe on all four pages at 1280 and 360 px finds no
  violations, and the static accessibility test now includes `docs.html`.

- Offline spelling: common words the bundled en-GB dictionary lacks are no
  longer flagged — "adapter" (it used to offer "adapted") and everyday tech
  words such as "dev", "repo", "config", "webview", "worktree", "codebase",
  "monorepo", "localhost" and "async", nor web-development terms such as
  "textarea", "iframe", "debounce", "whitespace", "npm", "pnpm" and "dialogs".
  `packages/core/spell/precision.test.ts` covers them.

## 2026-11-20 — bug hunt: synonyms flake root-caused; suites green

Baseline gate on a clean tree (main `cf3f802`): `pnpm check` **77 files /
894 tests** PASS, `format:check` PASS, `@quill/extension` (apps) build
PASS, Mac webview build PASS, both headless smokes PASS, legacy
`packages/extension` typecheck + **22 files / 331 tests** PASS + build
PASS, full Playwright mock suite **246 passed / 11 skipped / 1 failed** —
the one failure being the synonyms double-click flake recorded twice
across prior sessions (passes 3/3 in isolation).

**P2 fixed — the synonyms double-click flake, root-caused at last**
(UI commit `0b4e960`). The failing case (dblclick an uncurated word,
menu appears anyway, 14 polls) was a stale-model bug, not menu geometry:
`maybeShow` sliced the clicked word from `session.adapter.text` — the
cached model — using offsets from the live selection. A programmatic
value change (fill, page scripts) fires no input event, so the model
lagged the DOM; the stale slice at the new offsets happened to be a
thesaurus word ("thought" via "think") and a bogus menu opened. Fix:
`adapter.read()` re-syncs the model before slicing, and any open menu
closes the moment a new dblclick lands. A new deterministic e2e
reproduces the exact flake signature on the old code and passes after;
`inline.spec.ts` 29/29, and the full mock suite has since passed twice
with zero flakes.

**Also this session:** the two voice.spec wire-assertions gained the
missing `engine.real` skip guard (they crashed the harness against the
live engine; the pure-UI Academic-preset test stays live and passes
there, `40b73f7`); snippets gained **.txt import/export** — the last
recorded backlog candidate (`;shortcut | Name` blocks, duplicate names
skipped, byte-exact export round-trip, `a726dae`); the real-engine
full suite is green — **194 passed / 0 failed** in 4.4 min after one
environmental proxy-degradation window (two gdocs 90-s hangs that pass
isolated and in the clean rerun; engine failure logs are now
timestamped for attribution).

Also verified this session: every one of the 44 historical `BUGS-*`
findings is still fixed in the current tree (spot-checked in code);
cargo check + 7 Rust tests, `swiftc -typecheck` and the Swift NDJSON
protocol smoke pass; code health is clean (no TODO/FIXME in shipped
code, empty catches are narrow and documented, zero `as any`); the
Mac-side and app-side engine-probe robustness work is recorded in
`docs/STATUS-engine.md` (2026-11-20 section) and `docs/TASKS.md`.

**Final gate, twice, identical:** `pnpm check` **77 files / 894
tests**; `format:check`; `@quill/extension` (apps) and Mac webview
builds; both headless smokes (4 underlines / 1 overlay; webview panels,
no JS errors); legacy `packages/extension` typecheck + **22 files /
334 tests** + build + full Playwright mock **248 passed / 11 skipped /
0 failed**.

## Integration verification — 2026-11-17 (LANE 5)

Verified in the merged tree `wt/integration-mac` (`quill-v2` @ `4600fca`, already
containing `git merge engine`). All commands were serialized through
`.wt/heavy.sh`:

- `pnpm check`: **PASS** — typecheck clean, ESLint clean, **770 tests / 68 files**
  (up from 247 when this file was first written; includes the merged engine and
  UI lanes).
- `pnpm format:check`: **PASS**.
- `pnpm --filter @quill/extension build`: **PASS** — `apps/extension/dist` loads
  `content/entry.js` + `background/index.js`, `host_permissions: []`, no network
  tokens in shipped JS.
- Privacy/compliance guardrail (`packages/core/audit/compliance.test.ts`):
  **PASS** (6 tests).
- Headless e2e smoke: **PASS** — the built MV3 extension loaded in headless
  Brave over CDP and painted 4 underlines for known mistakes; the webview bundle
  rendered both panels with "AI not connected" and no JS errors. No Playwright/
  Puppeteer is installed, so CDP via Node built-ins was used. Reproducible with
  `./verify-headless.sh`.

Full matrix, build output, and risks: `docs/extension/INTEGRATION.md`.
Note: the paths below reflect the extension lane's original `packages/extension`
layout; the authoritative layout in this tree is `apps/extension`.

Load it: `brave://extensions` → Developer mode → Load unpacked → `/Users/ops/quill/packages/extension/dist`
(details in `docs/extension/INSTALL.md`).

## Before / after (this run)

All numbers are from headless, mock-engine specs unless marked otherwise. "Before" is the
fresh baseline measured this morning; "After" is after tasks 1–9 with all tests green.

| Measurement                                           |                Before |                     After | Target                     |
| ----------------------------------------------------- | --------------------: | ------------------------: | -------------------------- |
| Unit tests (`npx vitest run`)                         | 247 passed / 15 files | **262 passed / 18 files** | green                      |
| Typecheck (`tsc --noEmit`)                            |              0 errors |              **0 errors** | green                      |
| Keystroke → typo underline visible (median)           |  543 ms (p90 1622 ms) |   **171 ms (p90 180 ms)** | <150 ms after the pause    |
| Pause → score + tone in side panel                    |               1994 ms |               **1815 ms** | lower is better            |
| Rewrite click → first words (mock)                    |                 56 ms |                 **14 ms** | model-bound on real engine |
| Keydown → paint, 2,000-word textarea, Quill on        |                 21 ms |                 **12 ms** | ~browser baseline (5 ms)   |
| Keydown → paint, 2,000-word contenteditable, Quill on |                 25 ms |                 **12 ms** | ~browser baseline (5 ms)   |
| Long tasks while typing 200 chars (textarea / CE)     |                 0 / 0 |                 **0 / 0** | 0                          |
| Frame gap p95 while typing                            |               16.8 ms |               **16.8 ms** | 16.7 ms (60 Hz)            |
| Key → underline painted p50                           |          25.9 / 26 ms |        **25.9 / 25.5 ms** | one frame                  |

The underline improvement comes from a 70 ms fast debounce (was 250 ms) plus an optional
`visibleRange` hint that makes the engine check visible paragraphs first. Typing smoothness was
not traded away: long tasks stayed at zero and per-frame paint time improved.

## What changed in this run

- **Streaming card**: the rewrite result now renders each SSE delta as it arrives and shows a
  live "Streaming live · first token 0.8s · N tokens" badge, so token-by-token output is visible.
- **Speed**: 70 ms fast debounce, visible-range hint sent on `/check/fast`.
- **Learning**: accepts/dismisses carry the suggestion fingerprint; "Never show this again" on
  both the hover card and side-panel card mutes a pattern in the engine (accepting unmutes it).
- **Cards**: score at the top, one-line reason, before → after, Accept / Dismiss / Never,
  Accept all correctness, Tab = accept, Esc = dismiss.
- **New features**: per-site goals (`siteProfiles`, with casual defaults available for Slack and
  X in Settings → Sites), full-text "Improve it" from the side panel, and "Sound like me", which
  builds a custom-rewrite instruction from rewrites the user kept.
- **Polish**: clearer offline message (including why the engine is local), empty state with the
  document score, dark-mode coverage verified by tests.
- **Personal dictionary**: add / remove / search / import / export already existed and is covered
  by the options tests; unchanged in this run.

## Verification (final run)

| Check                                                             | Result                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npx tsc --noEmit -p tsconfig.json`                               | 0 errors                                                                              |
| `npx vitest run`                                                  | 262 passed (18 files)                                                                 |
| `npx playwright test --workers=2` (full e2e, mock engine)         | **214 passed, 10 skipped, 0 failed**                                                  |
| `QUILL_PERF=1 npx playwright test perf typing-smooth --workers=1` | 6 passed                                                                              |
| `npx playwright test smoke --workers=1` (rebuilt dist)            | 1 passed — extension loads, service worker reaches the engine, content script answers |

Skipped tests remain deliberate: opt-in perf measurements and real-engine-only cases.

## Not done / limitations (honest)

- Live logged-in sites were not driven in this environment (no sessions for Gmail, Notion, X,
  Slack, ChatGPT, Google Docs). Local fixtures with the same editor frameworks are used instead.
- Real-engine `/rewrite` first token improved from 1.5–2.8 s to ~0.76 s p50 (direct measurement),
  but occasional samples still exceed 1 s under proxy load. See `docs/extension/REQUESTS.md`.

## Needs owner

- Spot-check Gmail / Notion / X / Slack in a logged-in Brave (underline, Accept, Ctrl+Z).
- Try the real Google Docs 5-minute checklist at the end of `docs/extension/GOOGLE_DOCS.md`.

## Notes for the next agent

- Source of truth: `packages/extension/**` on `main` in `/Users/ops/quill`. `dist/`, `dist-*/`, `test-results/` and
  `test/fixtures/.built/` are build outputs (ignored by git). Never edit them.
- Decisions with reasons: `docs/extension/DECISIONS.md`. Contract notes for the engine: `docs/extension/REQUESTS.md`.

## 2026-11-17 — final five-lane integration

- [x] Merged `engine` into `quill-v2` (`7962d11`), then all five lane branches.
- [x] UI: keyboard accept/dismiss, ignore-everywhere, undo toast, dark mode and
      reserved layout (`38b793b`); before/after PNGs in `docs/extension/screenshots/`.
- [x] Adapters: textarea mirror origin, scroll/resize/zoom re-measure, clipping,
      caret/selection, native undo, nested/long-document integrity, Gmail gating,
      Docs guarded insert (`eb28566`); 22/22 new e2e tests pass.
- [x] Contract: `UNDO_REPLACEMENT` and persisted `IGNORE_RULE` wired through
      cards, side panel, background and content (`84f97b5`).
- [x] Gate on the final merged tree: `pnpm check` (74 files / 820 tests),
      `format:check`, extension + webview builds, `cargo check`/`cargo test`
      (7 tests), compliance guardrail (6), and both headless smoke tests PASS.
- **Needs owner:** logged-in Gmail / Docs / Notion / Outlook spot checks and
  macOS Accessibility permission. The Mac app is built (webview + Rust release
  - Swift helper) but not installed or launched; back up any installed copy
    before replacing it.

## 2026-11-17 — backlog completed

- [x] Personal dictionary **import/export** in the options page: local .txt
      import with de-duplication and a stable sorted export, one settings write,
      injectable file helpers, and a status message. 7 new pure-helper tests plus
      store/UI regression tests.
- [x] Writing **goals now affect suggestions end to end**: the background
      applies `applyGoals()` to every check result (presentation issues only;
      correctness never weakened), with a regression test, and the side panel
      explains the active goals in plain language.
- [x] Final gate: `pnpm check` 75 files / 836 tests, `format:check`, extension
      build and both headless smoke tests PASS.

## 2026-11-17 — AI-written signal in the side panel

- [x] Added a deterministic, local-only `@quill/core/ai-detection` detector:
      low / medium / high label, 0–1 likelihood, named evidence and the exact
      disclaimer "Heuristic only — not proof of AI authorship." 17 tests.
- [x] The insights payload now carries `aiWriting` (additive optional), and
      the side panel renders an "AI-written signal" section with a likelihood
      bar, evidence rows and a visible disclaimer; 3 new UI tests.
- [x] This is a surface-style heuristic, **not** an authorship proof. No model,
      SDK, network or telemetry; no model names appear in the feature.
- [x] Gate: `pnpm check` 76 files / **856 tests**, `format:check`, extension +
      webview builds and both headless smoke tests PASS.

## 2026-11-17 — "Make it sound human" (inverse of the AI signal)

- [x] Added deterministic `@quill/core/humanize` (`humanizeText`): plainer
      connectives, hedge removal, contractions and filler shortening, with a
      per-family change report and an explicit disclaimer that it cannot
      guarantee how any reader or detector will judge the text. 18 tests.
- [x] New additive `REPLACE_DOCUMENT` message: background forwards it; the
      content script applies it only when the active editor still matches the
      expected text, through the existing safe edit path (native undo, caret
      preserved), with an Undo action in the side panel.
- [x] Side panel "Make it sound human" button shows the change count, the
      rewritten preview and the disclaimer.
- [x] Demonstration: a formulaic paragraph scored high (0.73) by the local
      AI-written detector scored low (0.23) after rewriting — a surface-signal
      change, **not** a claim of fooling any detector.
- [x] Gate: `pnpm check` 77 files / **891 tests**, `format:check`, extension +
      webview builds and both headless smoke tests PASS.

## 2026-11-17 — serial continuation and real student flows

Engine `5158845` merged into main as `4c602d4`; UI fix/test commit `5ad988c`.
A real headless flow found that edits sent by a panel opened in an extension
page tab were forwarded to that tab instead of the editor. The background
now remembers the tab that supplied the mirrored text and routes extension-
page replace/accept/Undo there. Content-script origin routing is preserved;
three new regression tests cover the panel cases.

Verified on the merged tree:

- `pnpm check`: typecheck/lint clean, **77 files / 894 tests PASS**.
- Extension build and Mac webview build: PASS.
- Headless local essay, email and tweet: underlines, accept and dismiss PASS.
- Real extension panel: AI-written signal and disclaimer visible; Make it
  sound human changes the active document; Undo restores it exactly.
- Webview smoke: results + insights panels render, no JavaScript errors.
- Workspace-local disposable profiles are removed after browser exit.

Backend separately verified: full pinned Haiku frozen-v2 **P90.3/R87.2/F1 88.7**,
3.6% clean flags, 0 upstream errors; hard negatives 43/44 clean (97.7%). Real
HTTP `/check` 200/200 complete, **3322 ms p95**, P/R/F1 90.6, zero HTTP errors;
health ok/rules/ai true after the run. Engine **191 tests** and build pass.
A confirmed LT stdout logging deadlock was fixed and regression-tested.

The built `apps/extension` and Mac webview use the offline core; this smoke
does not claim HTTP integration. The older `packages/extension` client still
uses `/check/fast` for underlines. Neither fast path was changed. Full scope,
all three before/after rows, and rejected experiments: FINAL_REPORT.md §12 and
`docs/engine/CONTINUATION.md`. `pnpm format:check`: PASS.

Owner only: rewrite fast-fallback wording sign-off, Mac Accessibility,
logged-in Google Docs/Gmail/etc. checks, signing/notarization. None attempted.

## 2026-11-18 — student-flow bug hunt + improvements

Fresh baseline, then the extension was driven as a real student on local
test pages through a new `packages/extension/test/e2e/student-flow.spec.ts`
(11 tests, mock + real engine): 5,000-word essay, large clipboard paste,
fast typing during an in-flight check, undo/redo after accepting, tab
switching mid-check, the side panel at 320 px in light and dark, the
personal dictionary, emoji/CJK text, Fix-all plus stepwise exact undo, the
engine going away mid-session (calm offline card, recovery without
reload), a degraded fast path, the new keyboard flow, and the explain
popover on the real engine. Both headless smokes and the apps/extension
side panel (320 px, both themes) were re-verified.

**P1 found and fixed (engine `938e4b8`):** after Fix all correctness on
"I recieve teh letter." the corrected sentence was immediately re-flagged
("receive" → "received") — the AI invented past context for valid bare
present tense. Fixed in the engine prompt; the real-engine spec that
exposed it passes unchanged. P2 observations recorded in TASKS.md
(stepwise undo after Fix all; cold-start `/health` can briefly report
`ai:false`; "essay mode" does not exist as a feature).

**Shipped with the engine changes:** explain popovers everywhere now show
**Why:** (one short sentence) and **Example:** (deterministic before →
after) labelled rows; the side panel always asks the engine and upgrades
the suggestion's own explanation in place. Text stats gained **Avg.
sentence** and **Reading level** tiles (local fallback before the full
check). The inline card's keyboard flow changed deliberately: **Tab moves
to the next flag** (scrolls, selects, opens its card), **Enter accepts**,
**Esc dismisses**. New `test/unit/engine-timeout.test.ts` covers
`callEngine`'s previously untested timeout/offline/abort branches.

Gate on main after `git merge engine` (`67160e2`): `pnpm check`
**77 files / 894 tests PASS**, `format:check` PASS, extension + Mac webview
builds PASS, both headless smokes PASS (4 underlines / 1 overlay; both Mac
panels, no JS errors). Legacy HTTP extension (`packages/extension`):
vitest **19 files / 273 tests**, typecheck, build, Playwright **mock
225 passed** and **real 179 passed** (0 failed each).

**Autocorrect stays off in Google Docs mode (decided 2026-12-26).** Everywhere
else it replaces text in the focused editor in one step. In Docs the only way to
change existing text is Docs' own Find box, which takes focus: anything typed
while it is open would land in the search field or over the found word. Fixes in
Docs therefore remain explicit (Accept, Fix all). This is from reading
`src/content/gdocs/apply.ts`; it was not tried in a real document.

**Offline checker, quieter on real prose:** grammar rules now skip links, code
and lines in other languages, as spelling already did; "wait... mostly" is not
asked for a capital; and "Hard-to-read sentence" needs at least 15 words and
grade 14 (was any length and grade 12).

**Three ways Quill could damage text, fixed (2026-12-26).** Each has a browser
spec that failed before.

- **Autocorrect and snippets in Lexical and Slate** (the libraries behind Reddit
  and Discord boxes) inserted the fix at the caret instead of over the word:
  "I beleive teh" became "I beleive believeteh". The edit now names the range it
  replaces, and in Slate it waits for the editor to finish the keystroke. In a
  burst with no pause between keys Slate skips the fix, and the underline stays.
  `autocorrect.spec.ts` now types into all nine editor fixtures. These are the
  real libraries in test pages; the live sites were not tried.
- **Synonyms** overwrote whatever stood at the old position if the text changed
  while the menu was open. The word is now found again, or nothing is changed.
- **Length-limited fields:** a replacement that does not fit is refused instead
  of being cut off mid-word.

Mock suite 279 passed, 11 skipped, 0 failed; unit 344 passed.

**Fixes that race with other edits, and mention chips (2026-12-26).** In rich
editors a fix takes a frame to apply. If the text changed in that frame (fast
typing, a co-author) the fix landed on other words; it is now dropped and the
suggestion returns at the word's new place. Text the writer cannot edit, such as
an "@name" chip, is no longer underlined. Mock suite 281 passed, 11 skipped, 0
failed.

**Model-dependent specs run with a stand-in model (2026-12-26).** The ten
rewrite and reply specs that fail on a machine without a model all pass against
the real engine when a small local server streams made-up text in its place
(rewrite, reply, voice and student-flow specs: 28 passed, 11 skipped). That
covers streaming, applying, stopping and retrying, not the quality of the text.

**Settings saved at the same moment (2026-12-26).** Adding two words to the
dictionary in quick succession could lose the first: both changes started from
the same old settings. Changes made on one page now run one after another. Two
different tabs saving within the same few milliseconds can still collide.

**Offline extension (`apps/extension`): paragraphs and double edits
(2026-12-26).** It read rich editors through `textContent`, which glues
paragraphs together, so it could report mistakes between two paragraphs, and a
fix at the end of one merged it with the next. It now reads one line per visual
line (`content/fieldText.ts`). A fix that changed a word's length could also be
applied twice ("alot" became "a lott"), because the browser's own edit was not
recognised as done. Both were reproduced and rechecked in Chromium. Three
existing tests described the glued text and now describe the separate lines.

**Side panel follows the page (2026-12-26).** After a reload, or when the frame
holding the text box was removed, the panel went on showing the old text and
suggestions; after a change of `#hash` it went empty until the next keystroke.
Pages now say when they go away, and are asked again when only their address
changed.
