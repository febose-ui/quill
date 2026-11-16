# R5 — Extension adapters bug review (Gmail / Docs / rewrite)

| Item | Detail |
| --- | --- |
| Task | R5 — read-only bug hunt in `apps/extension/gmail/**`, `apps/extension/gdocs/**`, `apps/extension/rewrite/**` |
| Reviewed snapshot | Worktree `t3-5e1d2405-43f92fbb6e8b6514`, HEAD `7be5957` (`docs: define bug sweep review tasks R1-R8`) |
| Base branch named in brief | `quill-v2` |
| Dependencies | `pnpm install --offline --frozen-lockfile` (offline store only; no network) |
| Test baseline | `pnpm exec vitest run --config vitest.config.ts apps/extension/{gmail,gdocs,rewrite,content}` → **13 files / 111 tests pass**. All findings below are gaps not covered by the existing suite. |
| Method | Static reading plus temporary in-repo scratch tests (created under `apps/extension/**`, run, and deleted before this report). No source/config/test file was modified. |

## Summary

**7 findings: 4 major, 3 minor.** No blocker. The Gmail and Docs adapter wiring has several
real correctness bugs (over-broad editor detection, stale editor state, wrong active editor,
and a clipboard fallback that corrupts text if followed). The rewrite card and the offline /
no-network constraints are in good shape.

---

## Finding 1 — Gmail: every contenteditable on a Gmail host is treated as a compose editor (duplicate/wrong editors)

**Severity:** major
**Location:** `apps/extension/gmail/detect.ts:79-86` (specifically `:83`), with the dedupe loop at `:104-111`

**What breaks.** `isGmailCompose()` returns `true` for *any* editable element on a
`mail.google.com` host because the weak host fallback is a sufficient condition:

```ts
if (isEditable(el)) {
  return hasComposeAncestor(el) || isGmailHost();   // line 83
}
```

`findComposeEditors()` (`:92-113`) then returns *all* such elements — the dedupe loop only
drops non-editable wrappers that contain an editable descendant; it never drops distinct
editable siblings. Consequences through the shipped wiring
(`apps/extension/content/entry.ts:24` → `registerEditor`):

- A compose body and any other contenteditable on the Gmail page (recipient chip fields,
  embedded Chat/Keep panes, quick-compose widgets) are each reported and registered;
- because `registerEditor` activates whatever it is given (see Finding 3), the last element in
  DOM order wins, so underlines, `CHECK_REQUEST` and the `EDITOR_TEXT` mirror can be attached
  to the wrong field.

The over-broad match also defeats selector drift: if Gmail drops the `Message Body` label and
`ark-apa-container` class, the host fallback still matches *everything*, silently widening the
bug instead of failing closed.

**How to reproduce (verified).** Scratch test, happy-dom URL `https://mail.google.com/mail/u/0/#compose`:

```html
<div class="ark-apa-container">
  <div contenteditable="true" aria-label="To">recipient@example.com</div>
  <div aria-label="Message Body" contenteditable="true">Body text</div>
</div>
```

`findComposeEditors()` returned **2** editors (`['To', 'Message Body']`) and
`observeGmailCompose(cb)` invoked `cb` **twice**. Existing tests only exercise the host fallback
with a *single* contenteditable (`gmail.test.ts:76-80`).

**Proposed fix.** Keep the host signal as a *hint*, not a sufficient condition. Require a
compose-context signal even on a Gmail host, e.g.:

```ts
if (isEditable(el)) {
  return hasComposeAncestor(el) ||
    (isGmailHost() && el.matches('[role="textbox"][aria-multiline="true"]'));
}
```

Alternatively return only the unique editor per compose container (one editor per
`.ark-apa-container` / `Message Body` subtree) and never bare host-only editables. Add a test
with two contenteditables on a Gmail host asserting only the real body is returned.

---

## Finding 2 — Removed Gmail compose editors are never unregistered: stale overlay, card and active field

**Severity:** major
**Location:** `apps/extension/gmail/observe.ts:22-59` (no removal notification),
`apps/extension/content/entry.ts:24` and `:31-35` (only `registerEditor` is wired; teardown never
calls `unregisterEditor`), `apps/extension/content/index.ts:234-242` (`onMutation` handles only
`addedNodes`)

**What breaks.** `observeGmailCompose` reports each editor exactly once via a `WeakSet` and has
no callback for removal. The content controller's own `MutationObserver` (`onMutation`) likewise
ignores `removedNodes`. When Gmail closes/discards a compose or navigates SPA-style, the detached
editor remains `activeField`, and its overlay and suggestion card stay in the document. The
controller keeps requesting checks and mirroring text for an element that is no longer in the UI;
a detached node's `getClientRects()` is empty, so the orphan overlay degenerates to
`top:0/left:0; width:0; height:0`. The module README itself states the entry should pass editors
to `registerEditor/unregisterEditor` (`gmail/README.md:64,71`), but the shipped entry never wires
`unregisterEditor`.

**How to reproduce (verified).** Scratch test reusing the harness in `content/index.test.ts`:

1. `start()` + `observeGmailCompose((el) => registerEditor(el))` with one compose fixture;
2. deliver a `CHECK_RESULT` so `getOverlay(editor)` is defined and `.quill-suggestion-card` exists;
3. `editor.parentElement.remove()` (Gmail closes the compose), wait a tick.

Result: overlay **still defined** (a zero-size overlay at 0,0) and the suggestion card **still in
the DOM**. Only a full `stop()` clears them; neither observer teardown nor compose removal does.

**Proposed fix.** Add removal reporting to the observer API (e.g. `observeGmailCompose(onAdd, onRemove)`
using `record.removedNodes` plus a `WeakSet` of seen editors), and have the entry call
`unregisterEditor(el)` for removed editors. At minimum, make `onMutation` in
`content/index.ts` process `record.removedNodes` and call `unregisterEditor` for known fields,
and call `unregisterEditor` for each observed editor in `entry.ts::teardown()`.

---

## Finding 3 — `registerEditor` steals the active field from the actually-focused compose

**Severity:** major
**Location:** `apps/extension/content/index.ts:128-132` (`registerEditor`)

**What breaks.** `registerEditor` calls `setActiveField(el)` unconditionally whenever `el` is not
already active, with no focus or connectivity check:

```ts
export function registerEditor(el: HTMLElement): void {
  knownFields.add(el);
  if (activeField === el) return;
  setActiveField(el);
}
```

With more than one compose window open (Gmail supports this), the observer's initial scan reports
each editor once; each call activates that editor. At page load the native controller activates
the *focused* editor (`start()` line 274-275), but the observer then walks the remaining editors
and activates the last one in DOM order, overriding the user's focus. Checks, underlines and the
panel then target the wrong draft.

**How to reproduce (verified).** Scratch test with two compose windows (`id="a"`, `id="b"`), `a.focus()`:

- after `start()` the only `CHECK_REQUEST` has `text: 'A body'` (correct);
- after `observeGmailCompose((el) => registerEditor(el))` the checks are
  `['A body', 'B body']` and the last one is for B — even though `document.activeElement.id === 'a'`.

**Proposed fix.** Do not override a live, focused editor. For example:

```ts
export function registerEditor(el: HTMLElement): void {
  knownFields.add(el);
  if (activeField === el) return;
  if (activeField?.isConnected && document.activeElement && activeField.contains(document.activeElement)) return;
  setActiveField(el);
}
```

and only auto-activate a newly observed editor when there is no active field or the active field
is detached (`!activeField?.isConnected`). Add a two-editor, one-focused regression test.

---

## Finding 4 — Docs clipboard fallback copies the whole unique window but tells the user to select only the bare original (duplicates text)

**Severity:** major
**Location:** `apps/extension/content/gdocsPanel.ts:115-135` (`:117-133`),
`apps/extension/gdocs/logic.ts:299-316` (`buildFixPlan` unique-window `replacementText`)

**What breaks.** For an issue whose original text is ambiguous but has a unique surrounding
window, `buildFixPlan` returns `unique: true` with `query` = the window (e.g. `"the lazy"`) and
`replacementText` = the *whole window with the fix applied* (e.g. `"The lazy"`). `applyFix` passes
`plan.replacementText` as the text to copy (`gdocsPanel.ts:122`), and the no-clipboard hint tells
the user:

```
Select "the" and copy and paste yourself: "The lazy".
```

Docs blocks synthetic input in the normal case, so this fallback is the primary user path.
Following the instruction selects only `"the"` but pastes `"The lazy"`, producing
`"The lazy lazy dog…"` — the fix duplicates the context word. The `copied` branch (`:129`) also
copies `"The lazy"` without saying that the *whole window* must be selected, so even that path
is misleading.

**How to reproduce (verified).** Scratch test with the annotated text
`"the quick brown fox the lazy dog"`, an issue at `[20,23)` (`'the'` → `'The'`), a stub driver
returning `false`, and a clipboard spy: `buildFixPlan` yields `query: 'the lazy'` /
`replacementText: 'The lazy'`; the clipboard spy received **`"The lazy"`** while the issue's
`original` is only `"the"`. The existing `gdocsPanel.test.ts:97-114` only covers the trivial case
where `replacementText === replacement` (`'The'`), so it misses this.

**Proposed fix.** Make the instruction match the copied text. Either:
1. keep copying `plan.replacementText` and make the hint name the full window to select
   (`Select "${plan?.query ?? view.original}" …`), or
2. copy only `view.replacement`/`replacement` and keep the "select the original word" hint,
   applying the plan-window replacement only through the synthetic path.

Include `plan.query` in `FixApplyResult` so the panel can render the correct selection target,
and add a repeated-word regression test.

---

## Finding 5 — `readDomText` returns an empty annotated result when run text is unreadable, blocking all later fallbacks

**Severity:** minor
**Location:** `apps/extension/gdocs/text.ts:44-68` (annotated branch `:45-54`, loose branch `:56-68`)

**What breaks.** Both annotated branches return as soon as they see at least one matching group,
without checking whether the extracted text is actually non-empty:

```ts
const groups = doc.querySelectorAll(DOCS_SELECTORS.annotatedParagraph);
if (groups.length > 0) { ... return { source: 'dom-annotated', text: normalizeDocText(...) }; }
```

If Docs changes the attribute that carries run text (selector drift — e.g. text moves from
`rect[aria-label]` to `textContent`), `aria-label` reads as `''` for every run and the function
returns `{ source: 'dom-annotated', text: '' }`. That early return prevents the legacy-renderer
branches from running, and the adapter then treats `dom.text.trim()` as false and degrades to the
selection mirror (`:64-73`) — a single selection instead of the whole document, with no signal to
the user that the canvas read failed.

**How to reproduce (verified).** Scratch test with an annotated group whose `<rect>` has no
`aria-label`, followed by a valid legacy paragraph:

```html
<div class="kix-canvas-tile-content"><svg><g role="paragraph"><rect></rect></g></svg></div>
<div class="kix-paragraphrenderer">Hello world</div>
```

`readDomText(doc)` returned `{ source: 'dom-annotated', text: '' }`; the expected fallback
`"Hello world"` was never read.

**Proposed fix.** Only return the annotated read when the normalized text is non-empty; otherwise
continue to the next strategy. Apply the same guard to the loose-run branch and to the legacy
branches. Consider returning `null` (or a `source: 'unreadable'` marker) when no strategy yields
text so the panel can surface a "canvas text unavailable" state instead of silently switching to
selection.

---

## Finding 6 — A throwing `onSnapshot` becomes an unhandled promise rejection in the Docs adapter

**Severity:** minor
**Location:** `apps/extension/gdocs/adapter.ts:92` (`options.onSnapshot(snapshot)`), floating calls at `:101` and `:116` (`void refresh()`)

**What breaks.** `refresh()` wraps only `options.check()` in `try/catch` (`:78-82`). The
`options.onSnapshot(snapshot)` call at `:92` is outside any guard. `start()` and `scheduleRefresh()`
invoke `refresh()` with `void`, so if a consumer's `onSnapshot` throws, the resulting rejected
promise is unhandled. The adapter is a public API (`gdocs/index.ts:17`), so a throwing or
buggy renderer turns into a console-level unhandled rejection (and, in strict runtimes, a crash).

**How to reproduce (verified).** Scratch test: create the adapter with a valid Docs document and
`onSnapshot: () => { throw new Error('boom'); }`, call `start()`, attach a
`process.on('unhandledRejection')` listener, wait 50 ms. Observed **1** unhandled rejection.

**Proposed fix.** Guard the callback:

```ts
try { options.onSnapshot(snapshot); } catch { /* consumer errors must not reject refresh */ }
```

or attach `.catch(() => undefined)` to every internal `void refresh()` call, while leaving the
public `refresh()` return value able to report genuine failures to callers that await it. Add a
regression test with a throwing `onSnapshot`.

---

## Finding 7 — Docs `selectionchange` is listened for on the top document, but Docs selects text in the hidden iframe

**Severity:** minor (browser-behaviour dependent; needs real-browser confirmation)
**Location:** `apps/extension/gdocs/adapter.ts:115`, with the iframe reader at `apps/extension/gdocs/text.ts:93-114`

**What breaks.** `start()` registers `doc.addEventListener('selectionchange', scheduleRefresh)` on
the top document. The selection used by the fallback (`readSelectionText` → `textEventTarget`)
lives inside Docs' hidden `docs-texteventtarget-iframe`. `selectionchange` is dispatched on the
document that owns the selection and does not cross into the parent document, so this listener
never fires for the mirror the adapter actually reads. The only other refresh trigger is the
`MutationObserver` on the top `body` (`adapter.ts:110-114`), which observes `childList` and
`characterData` only; Docs paints selection highlighting on `<canvas>`, so changing a selection
need not mutate observed DOM. Result: after the initial read, the panel's selection-based text can
stay stale until some unrelated DOM change happens. On first load the mirror is usually empty, so
the panel may fail to mount at all until a mutation occurs.

**How to reproduce (steps for a real browser, not happy-dom).** Open a Docs document whose canvas
has no accessible DOM copy (so `readDomText` returns `null`), mount the integration, select a
sentence, then change the selection without typing. Observe that `refresh()`/`onSnapshot` is not
called for the selection change alone; dispatching `selectionchange` on the iframe document shows
the top-document listener never sees it.

**Proposed fix.** Attach the `selectionchange` listener to the iframe's document once the hidden
iframe exists (`textEventTarget(doc)?.doc`), re-attaching on iframe load or via a periodic
re-check; keep the top-document listener for native selections. Additionally, refresh on
`keyup`/`mouseup` within the iframe, and expose a manual refresh affordance in the panel.

---

## Verified correct

- **No network / SDK / model code in scope.** `apps/extension/gdocs/no-network.test.ts` and
  `content/gdocsPanel.test.ts:165-186` pass; manual grep of `gmail/**`, `gdocs/**`, `rewrite/**`
  source found no `fetch`, XHR, WebSocket, axios, `EventSource`, `sendBeacon`, or remote URLs.
  `rewrite/renderRewriteCard.ts:9-10` imports only the pure `Provider` interface / `NullProvider`.
- **Rewrite card calls the right provider methods.** `Provider` is `rewrite(text, style)` /
  `tone(text)` (`packages/core/ai/Provider.ts:1-4`); the card calls exactly those at
  `renderRewriteCard.ts:165-174`. Rejections are caught (`:194-207`), stale responses ignored via
  `requestId` (`:189,196,199,204`), `dispose()` is idempotent and cancels in-flight calls
  (`:221-226`). No unhandled rejection from `void this.rewrite()/tone()` button handlers.
- **"AI not connected" is present everywhere.** Rewrite placeholder + `NullProvider`
  (`renderRewriteCard.ts:13,142`; `Provider.ts:8,12`), Docs panel via `AI_STATUS_LABEL`
  (`selectors.ts:43`, rendered at `gdocsPanel.ts:180`, asserted at `gdocsPanel.test.ts:93`), and
  the Gmail/suggestion-card flow (`content/index.test.ts:487`).
- **Double registration for a single Gmail editor is correctly deduped.** `registerEditor`
  early-returns when the element is already active (`content/index.ts:130`) and `setActiveField`
  no-ops for the same field (`:113`); `content/index.test.ts:459-491` confirms exactly one
  `CHECK_REQUEST`. (The multi-editor problems are Findings 1 and 3.)
- **No wrong-frame double handling for Docs.** `manifest.json:20-26` sets `all_frames: false`, so
  the content script never runs in Docs' hidden iframe; `detectGdocsMode` classifies
  `about:blank` as `child-frame` and `adapter.start()` returns `false` for it
  (`detect.ts:20-29`, `adapter.ts:105-108`).
- **Fix/occurrence pure helpers behave as tested.** `findAllCI`, `queryWindows`, `planSelection`,
  `parseFindCount`, `relocate`, `buildIssueViews`, `truncateForCheck` all pass their dedicated
  tests (`gdocs/logic.test.ts`, 13 tests). Note: `occurrence`, `queryStart/End` and `unique` are
  currently *not consumed* by shipped application code (only by tests) — the default Docs input
  driver types `replacementText` into the sink without performing Find/occurrence stepping
  (`gdocs/apply.ts:58-79`), so the latent 0-based `occurrence.index` vs 1-based `parseFindCount`
  inconsistency has no runtime effect today.
- **Clipboard fallback never throws.** `copyReplacement` handles a missing clipboard and swallows
  `writeText` rejections (`gdocs/apply.ts:30-49`), and `applyFixWithFallback` catches driver
  errors (`:105-119`). (The *content* of the copied text is Finding 4.)
- **Full scoped suite green:** 111 tests across 13 files in `gmail`, `gdocs`, `rewrite` and the
  directly-wired `content` adapters.

## Total count

**7 findings** — major: 4 (Findings 1, 2, 3, 4) · minor: 3 (Findings 5, 6, 7) · blocker: 0.
