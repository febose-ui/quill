# Bug-sweep verification

Checked 2026-12-26 on branch `quill/8h-loop-20261225`, built on `9db631c`. It
covers all 44 findings in the eight `BUGS-*.md` reports against the current
code: 9 core algorithms, 7 core infrastructure, 5 background, 6 extension UI,
7 adapters, 6 Mac, 2 integration, 2 privacy.

**43 of 44 are fixed; R1-6 is fixed for word counts and remains approximate for
syllables.** Three needed new work in this pass (marked **new**). "Probe" means
the finding's own reproduction was run against today's code; "code" means the fix
was read in the source, where the suite passes but the reproduction was not re-run.

| Finding                                  | Verdict        | Evidence                                                                                                |
| ---------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| R1-1 long-word freeze                    | fixed          | probe: a 5,000-letter token takes 205 ms                                                                |
| R1-2 `'its'` in quotes                   | fixed          | probe: no flag                                                                                          |
| R1-3 `i.e.` / `e.g.`                     | fixed          | probe: no flag                                                                                          |
| R1-4 repeated-word runs                  | fixed          | probe: one issue for "the the the", none across a newline                                               |
| R1-5 dotted initialisms                  | fixed          | probe: one sentence each                                                                                |
| R1-6 accented and non-Latin words        | partly         | probe: words count correctly; "Café naïve résumé." scores 3 syllables, true count about 7               |
| R1-7 contractions in word counts         | fixed          | probe: no long-sentence flag                                                                            |
| R1-8 two sentence splitters              | fixed          | probe                                                                                                   |
| R1-9 malformed issues                    | fixed          | probe: dropped                                                                                          |
| R2-1 stale cached prefix                 | fixed          | probe: cached and fresh both give 1 issue                                                               |
| R2-2 dictionary change ignored by cache  | fixed          | probe: 1 issue, then 0 after adding the word                                                            |
| R2-3 `NaN` issue density                 | fixed          | probe: 0.025 for odd severities                                                                         |
| R2-4 goal adherence on odd severity      | fixed          | probe: 100 / 94 / 100                                                                                   |
| R2-5 two adherence formulas              | fixed          | `buildInsights.test.ts` compares both formulas                                                          |
| R2-6 cache returned by reference         | fixed          | probe: cached issues are read-only                                                                      |
| R2-7 options dropped                     | fixed, **new** | options were forwarded but nothing read them, so the popup switches did nothing; three regression tests |
| R3-1 word log inflation                  | fixed          | code: per-tab delta; `analytics.test.ts`                                                                |
| R3-2 replacement sent to the wrong tab   | fixed          | code: sender's tab; `index.test.ts`                                                                     |
| R3-3 unanswered `sendResponse`           | fixed          | code: rejection handler replies                                                                         |
| R3-4 bad goal patch resets goals         | fixed          | `index.test.ts`                                                                                         |
| R3-5 ignores shared between tabs         | fixed, **new** | state scoped per tab, with tests                                                                        |
| R4-1 underlines after resize             | fixed          | code: `redrawAll`; `overlay.test.ts`                                                                    |
| R4-2 underlines after inner scroll       | fixed          | code: scroll offsets; `overlay.test.ts`                                                                 |
| R4-3 daily goal overwritten while typing | fixed          | code: active-element guard                                                                              |
| R4-4 stale panel results                 | fixed          | code: `pendingChecks` correlation                                                                       |
| R4-5 panel check erases underlines       | fixed          | `index.test.ts`, concurrent check test                                                                  |
| R4-6 leaked pending checks               | fixed          | code: `discard` on failure                                                                              |
| R5-1 every Gmail editable matched        | fixed          | code: needs a compose signal                                                                            |
| R5-2 closed compose left overlays        | fixed          | code: detached fields are unregistered                                                                  |
| R5-3 observer steals the active field    | fixed          | code: focused editor wins                                                                               |
| R5-4 Docs clipboard text                 | fixed          | code: copies only the bare replacement                                                                  |
| R5-5 empty annotated read                | fixed          | code: falls through when empty                                                                          |
| R5-6 throwing `onSnapshot`               | fixed          | code: guarded                                                                                           |
| R5-7 selection in the Docs iframe        | fixed          | code: iframe listener; real Docs not checked                                                            |
| R6-1 Mac shortcut does nothing           | fixed, **new** | see below                                                                                               |
| R6-2 helper path mismatch                | fixed          | code: both use `apps/mac/selection/quill-selection`                                                     |
| R6-3 helper errors misparsed             | fixed          | code: tagged reply                                                                                      |
| R6-4 inert Mac buttons                   | fixed          | code: actions wired; see below                                                                          |
| R6-5 config test read the wrong file     | fixed          | code: reads `src-tauri/tauri.conf.json`                                                                 |
| R6-6 Mac word log inflation              | fixed          | code: `wordsToRecord`                                                                                   |
| R7-1 missing `./ai/Provider` export      | fixed          | code: in `exports`                                                                                      |
| R7-2 fixture shipped in the build        | fixed          | absent from `dist/sidepanel`                                                                            |
| R8-1 guardrail gaps                      | fixed          | code: scans every shipped source type                                                                   |
| R8-2 site link leaves its root           | fixed          | code: links to `docs.html`                                                                              |

## R6-1: the Mac shortcut

The earlier fix added a listener, but the app runs Tauri 1.8, which exposes its
event API to the page only when `withGlobalTauri` is set. It was not, so the
listener was a silent no-op. The window was also created hidden and never shown.

- `withGlobalTauri` is on in both config copies, with a test.
- The window appears once the selection is read, or when reading it fails.
- Closing the window hides it instead of destroying the listener.
- Apply hides Quill first, so the fix goes to the app the text came from.
- The helper selects the text it wrote, so a second fix replaces it instead of
  inserting another copy.

Tested by loading Tauri 1.8.3's own injected scripts with the webview code: the
shortcut event reaches the checker with the setting on, and nothing listens with
it off. The Rust shell type-checks for `aarch64-apple-darwin`.

**Not verified:** no Mac was available, so `main.swift` has not been compiled and
the shortcut, window and Apply behaviour have not been run on macOS.
