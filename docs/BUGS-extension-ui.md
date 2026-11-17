# R4 — Extension UI bug sweep

Scope reviewed: `apps/extension/content/**`, `apps/extension/cards/**`,
`apps/extension/popup/**`, `apps/extension/sidepanel/**` at base `7be5957`.

Method: static read of every source and test file in scope, plus the shared
message contract and background router for context. I could **not** execute
`pnpm check` / `vitest`: `node_modules` is absent in this worktree and installs
require network access, which the review rules forbid. Reproductions below are
concrete test/step sketches rather than executed failures. No source file was
modified.

Total findings: **6** (3 major, 3 minor). No blocker found.

---

## 1. Underlines are not re-measured on window resize / text reflow — major

**Location:** `apps/extension/content/index.ts:244-246` (`onViewportChange`) and
`apps/extension/content/overlay.ts:74-76` (`repositionAll`); contrast with the
`redraw()` path at `overlay.ts:244-248` that does re-measure.

**What breaks:** Every viewport change — including `resize` — is handled only by
`repositionAll()`, which moves/re-sizes the *overlay container* via
`positionOverlay()` (`overlay.ts:65-71`). The underline children, however, carry
absolute pixel `left`/`top`/`width` computed once at `renderPlan()` time
(`overlay.ts:83-95`, `215-225`). When a resize changes the editor's width and the
text reflows, those cached child coordinates no longer match the words. The
underlines stay at their old positions until something happens to call
`renderPlan()` again (a new keystroke / CHECK_RESULT), so they visibly point at
the wrong text.

**Reproduce (steps or test):**
1. Focus a textarea/contenteditable containing a checked issue whose word sits
   near the right edge.
2. Deliver a CHECK_RESULT so `renderPlan()` draws the underline.
3. Resize the window narrower so that word wraps to the next line.
4. Observe the underline remains at its old x/y instead of following the word.

A regression test can stub `Range.prototype.getClientRects`, render a plan,
change the stubbed rects to simulate reflow, dispatch `window` `resize`, and
assert the underline's `style.left/top` updated. It will not, because
`onViewportChange` never calls `redraw()`.

**Proposed fix:** On `resize`, re-measure, not just reposition:

```ts
function onViewportChange(): void {
  repositionAll();
  if (activeField) redraw(activeField); // re-runs renderPlan -> re-measures rects
}
```

(Or add a `redrawAll()` in `overlay.ts` that iterates all stored plans.) This
re-measures underline rects against the new layout.

---

## 2. Underlines misplace when the editor itself scrolls; textarea mirror ignores scroll offsets — major

**Location:** `apps/extension/content/index.ts:244-246,253-256` (scroll listener
captures scroll everywhere but only calls `repositionAll`), and
`apps/extension/content/overlay.ts:97-104` (`toLocalRect`) / `161-203`
(`measureTextarea`).

**What breaks:** A scroll inside the editable field (a scrollable `<textarea>`
or a `contenteditable` with `overflow`) does not change the field's bounding
rect, so `repositionAll()` leaves the overlay container where it is — and the
underline children are never re-measured, so they detach from the now-scrolled
text. For contenteditable this could be fixed by re-measuring (DOM Range rects
already reflect internal scroll), but for `<textarea>` the hidden mirror in
`measureTextarea()` is built from the full value with no accounting for
`field.scrollTop` / `field.scrollLeft`, so even a re-render would still draw the
underline at the unscrolled position.

**Reproduce:** Put a long multi-line text with a checked issue in a fixed-height,
scrollable textarea; render the underline; scroll the textarea down. The
underlined word scrolls out of view but its underline stays put at the old y
(or is drawn at the wrong y after a re-check).

**Proposed fix:**
- In `onViewportChange`, also re-render the active field's plan (as in finding 1)
  so contenteditable ranges are re-measured after internal scroll.
- In `measureTextarea`, offset the mark rect by the field's scroll: subtract
  `field.scrollTop` from the computed top and `field.scrollLeft` from the left
  (e.g. pass the scroll offsets into `toLocalRect` for the textarea path, or
  adjust `Rect.left/top` before returning).

---

## 3. Daily word goal input is clobbered by background repaints while the user types — major

**Location:** `apps/extension/sidepanel/ui.ts:391-392`.

**What breaks:** `paint()` runs on every store notification. The textarea is
explicitly protected from being overwritten while focused
(`ui.ts:394`, `document.activeElement !== text`), but the numeric daily-goal
input is not:

```ts
const dailyValue = String(goals.dailyWordGoal);
if (dailyGoal.value !== dailyValue) dailyGoal.value = dailyValue;
```

The number field only commits on `change` (blur), not on each keystroke
(`ui.ts:305-308`). So while the user is mid-typing a new value, any unrelated
state change — CHECK_RESULT or INSIGHTS_RESULT from a still-active editor
mirror (the panel auto-checks on `EDITOR_TEXT`, `index.ts:21,24`) — repaints and
snaps the field back to the stored value. The goal appears not to persist /
cannot be edited reliably while the document is being edited.

**Reproduce:** With the side panel following a live editor, focus
`#quill-goal-daily-word-goal`, select-all and type `2500`; before blurring,
cause any check result to arrive (keep typing in the editor). The input reverts
to the old value (e.g. `100`) instead of showing `2500`.

**Proposed fix:** Mirror the textarea guard:

```ts
if (document.activeElement !== dailyGoal && dailyGoal.value !== dailyValue) {
  dailyGoal.value = dailyValue;
}
```

Apply the same active-element guard to the select elements at `ui.ts:387-390`
for consistency (they are less affected because `change` fires immediately, but
the pattern is the same).

---

## 4. `CHECK_RESULT` is applied with no request/text correlation — stale results can overwrite the panel's issues — major

**Location:** `apps/extension/sidepanel/store.ts:152-200`, specifically the
`CHECK_RESULT` case at `155-160`; check dispatch at `213-219`, `241-247`, `282`.

**What breaks:** `handleMessage` accepts *any* `CHECK_RESULT` and replaces
`state.issues` unconditionally. It never checks the message's `requestId`
against a pending request, never checks that the result corresponds to
`state.text`, and never respects `manualOverride`. Consequences:

- A check started for older/different text (e.g. an `EDITOR_TEXT`-driven check
  that was already in flight when the user switched to the panel's own text box)
  resolves after the manual check and overwrites the issue list with issues for
  text that is no longer displayed.
- `setGoal()` (`store.ts:282`) fires an extra `CHECK_REQUEST` with no correlation
  either, so multiple in-flight checks can race; whichever replies last wins,
  regardless of which text/goals produced it.

When the displayed issues don't match `state.text`, Accept/Ignore operate on the
wrong issue (Accept sends `APPLY_REPLACEMENT` with offsets from the wrong text —
`store.ts:286-306`), which is the "Accept applying to wrong issue" failure mode.

**Reproduce (test sketch):**
1. `store.handleMessage({ type: 'EDITOR_TEXT', text: 'aaa' })` with a send stub
   whose CHECK_REQUEST reply is delayed.
2. Before that reply, `store.setText('bbb')` (manual override) and
   `await store.check()` with an immediate reply of issues-for-`bbb`.
3. Deliver the delayed `aaa` CHECK_RESULT.

Current code ends with issues for `aaa` while `getState().text === 'bbb'`.

**Proposed fix:** Track in-flight checks and ignore uncorrelated/stale replies:

- Keep a `Map<string, string>` of `requestId -> text` for every `CHECK_REQUEST`
  dispatched (including those from `setGoal`), remove on reply.
- In the `CHECK_RESULT` case, only apply when `message.requestId` is a known
  pending id **and** its recorded text equals `state.text`; ignore it otherwise.
- Additionally, ignore `CHECK_RESULT` while `manualOverride` is true unless it
  is the reply to a check explicitly started by `check()`/the panel text box.

(The existing tests inject bare `CHECK_RESULT` messages with arbitrary ids; they
would need to seed the pending map or use a small `check()`-based path — that is
a test-update consequence of fixing the real correlation gap.)

---

## 5. A side-panel check can silently erase the content script's underlines/card — major (cross-surface; root cause outside reviewed scope)

**Location (symptom, in scope):** `apps/extension/content/index.ts:189-215`,
especially `198` (`clearSuggestion()`) and `209-211`
(`issuesByField.set(..., [...message.issues])` /
`renderPlan(field, buildDecorationPlan(text, message.issues))`).
**Root cause (out of scope):** `apps/extension/background/index.ts:517-526` —
a single global `pending` check; a new `CHECK_REQUEST` resolves the previous one
with an **empty** `CHECK_RESULT`.

**What breaks:** The background debounces all `CHECK_REQUEST`s through one
`pending` slot. When the side panel checks text (on `EDITOR_TEXT`, on
`setGoal`, or on the Check button), its request supersedes the content script's
in-flight request, which is answered with `issues: []`. The content script
cannot distinguish that artifact from a genuine clean result: it clears the
suggestion card and repaints the field with zero underlines even though the
field text is unchanged and still has issues. Underlines/cards vanish until the
next keystroke triggers a fresh check.

**Reproduce:** Focus an editor with a known issue; before the content check
resolves, change a goal in the side panel (which dispatches `CHECK_REQUEST`,
`store.ts:282`) or otherwise trigger a panel check. The card/underline for the
editor disappears despite no edit.

**Proposed fix:** The durable fix belongs in the background router: key pending
checks by `requestId` (or at least do not resolve a superseded check with an
empty issue list that consumers interpret as authoritative), or include a
`superseded` flag on the empty result so the content script can ignore it.
In-scope mitigation in `content/index.ts`: when an empty `CHECK_RESULT` arrives
while `requestedText === text` and the field still has cached issues, re-issue a
single verification check (guarded to avoid a loop) instead of immediately
clearing all underlines.

---

## 6. Failed checks leak entries in `pendingByRequest` / `textByRequest` — minor

**Location:** `apps/extension/content/index.ts:34-35,60-82`.

**What breaks:** `requestCheck()` inserts a `requestId -> field` and
`requestId -> text` entry. They are removed only in the successful
`CHECK_RESULT` path (`index.ts:193-195`). If `sendMessage` rejects (`.catch` at
line 78) or throws (catch at line 79) — e.g. the background is temporarily
unavailable — the entries are never removed, so the two maps grow for the life
of the page. `stop()` clears them, but not during normal running.

**Reproduce:** Stub `chrome.runtime.sendMessage` to reject, focus/type in a
field repeatedly, and inspect that the maps (via a test-only export or debugger)
retain every request id.

**Proposed fix:** Delete both entries in the failure paths:

```ts
const discard = () => {
  pendingByRequest.delete(requestId);
  textByRequest.delete(requestId);
};
void Promise.resolve(runtime.sendMessage(message))
  .then((response) => { if (response !== undefined) handleMessage(response); else discard(); })
  .catch(discard);
```
and call `discard()` in the synchronous `catch` too.

---

## Verified correct

- **XSS / DOM injection:** No production use of `innerHTML`, `outerHTML`, or
  `insertAdjacentHTML` anywhere in scope. `renderSuggestionCard.ts`, `ui.ts`
  (popup and sidepanel), and `gdocsPanel.ts` render all suggestion/user/issue
  text with `textContent`/`createTextNode`. The only `innerHTML` hits are in
  `*.test.ts` fixtures. Replacement values are placed in `button.dataset.value`
  and labels via `textContent` — safe.
- **"AI not connected" surfaces:** Present in the card
  (`cards/renderSuggestionCard.ts:9,182-190`), popup (`popup/ui.ts:94-98`),
  side panel (`sidepanel/ui.ts:339-347,411`), and Google Docs panel
  (`content/gdocsPanel.ts:178-181`, backed by `AI_STATUS_LABEL = 'AI not
  connected'` in the gdocs adapter). No missing surface found.
- **Listener/timer teardown (main paths):** `start()`/`stop()` in content
  correctly add/remove `focusin`, `input`, `scroll`, `resize`, the
  `MutationObserver`, and the `runtime.onMessage` listener, and clear
  `inputTimer` (`index.ts:249-313`). The card's Escape listener is attached with
  an `AbortController` signal and removed on close/navigation
  (`cards/renderSuggestionCard.ts:70-84`), so card navigation does not
  accumulate document listeners. Popup/sidepanel `render*` return unsubscribe
  functions.
- **Card navigation / "Accept after navigation":** `showSuggestionFor` rebuilds
  handlers bound to `issues[index]` on every `mount()` and closes the previous
  card first (`suggestions.ts:210-245`); the covered text is re-verified with
  `text.slice(start,end) === issue.original` in `resolveRange`
  (`suggestions.ts:54-62`) and `domRange.toString() === issue.original` for
  contenteditable (`suggestions.ts:141`). I found no case where Accept on a
  different issue's offsets can mutate the wrong text.
- **Drift verification in content APPLY_REPLACEMENT:** `index.ts:169-179`
  matches cached issues by `ruleId`+`start`+`end`, and `applyReplacement()`
  re-checks the original text before any mutation. The covered "no cached
  issue" and "text drifted" cases in `content/index.test.ts:373-403` reflect
  the code correctly.
- **Analytics NaN:** `clampPercent`, `dailyWordProgress`, `weeklyWordTotal`, and
  `formatReadingTime` (`sidepanel/store.ts:81-105`) all guard non-finite values,
  and the engine's `isFiniteInsights` (`apps/extension/engine/insights.ts:46-62`)
  guarantees finite `scores`/`goalAdherence` before they reach the panel.
  (Minor hardening note, not a live bug: `ui.ts:376` renders
  `Math.round(insights?.goalAdherence ?? 0)` without `clampPercent`; this would
  print `NaN%` only if a malformed INSIGHTS_RESULT were injected, which the
  normal contract path cannot produce.)
- **Category filters:** `visibleIssues` (`sidepanel/store.ts:109-112`) filters by
  exact `issue.category`, the six `CATEGORIES` match the `Category` union in
  `packages/core/src/types.ts:16-17`, and the buttons set `is-active` /
  `aria-pressed` correctly (`sidepanel/ui.ts:319-332,396-400`). No filter bug
  found.
- **No message loop / double-check amplification from EDITOR_TEXT:** the panel
  never republishes `EDITOR_TEXT` (`store.ts:173-184`); replies are fed back only
  through `handleMessage`, which does not re-dispatch. The debounce check path
  (`store.ts:221-239`) is covered by `sidepanel/store.test.ts:210-258`.
- **Goal persistence across reload:** `loadGoals()` → `GET_SETTINGS` →
  `SETTINGS_RESULT` restores `goals` into state and the selects/daily input are
  repainted from it (`sidepanel/store.ts:185-192,249-251`; `ui.ts:387-392`). The
  live-edit clobber in finding 3 is a separate, mid-edit issue.

### Total findings: 6
