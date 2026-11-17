# Gmail compose integration

`apps/extension/gmail` connects Quill's generic underline layer to Gmail's
compose editor. It is completely local and deterministic: pure DOM queries plus
a `MutationObserver`. There are no network calls, no private Gmail APIs, no
global page helpers, and no model/AI code.

## Public API

```ts
import { isGmailCompose, observeGmailCompose } from '@quill/extension/gmail';

// Detect a single element as a Gmail compose editor.
isGmailCompose(el): boolean;

// Watch the page for compose editors; returns a cleanup function.
const stop = observeGmailCompose((editor: HTMLElement) => {
  // Hand the editor to the generic underline layer (apps/extension/content).
});
stop(); // disconnect and stop all callbacks
```

## Detection strategy

`isGmailCompose(el)` recognises an editor using only stable, public signals:

1. `div[aria-label="Message Body"]` — the accessible name Gmail gives the
   compose body. This is the primary, most durable signal.
2. `.ark-apa-container` — the wrapper class used by Gmail's compose UI. It is
   treated as a compose marker even though it is not itself editable.
3. A `contenteditable` element that lives inside one of those containers, or
   (as a weak fallback) inside a `mail.google.com` host. This covers editors
   Gmail swaps in without the two markers above.

An ordinary `contenteditable` on a non-Gmail page with no compose context is
**not** reported, so other sites are untouched. Non-`HTMLElement` nodes return
`false`. The aria-label comparison is case-insensitive for resiliency.

Only public DOM structure is inspected. We do not call `gmail.*`, read internal
application state, or depend on selectors from outside this folder.

## Observing navigation

Gmail is a single-page app: compose windows open, close, and are replaced
without a page reload. `observeGmailCompose`:

- scans the document immediately for editors already present;
- installs a `MutationObserver` on `document.body` (`childList`, `subtree`, plus
  `contenteditable` / `aria-label` / `class` attribute changes) to catch editors
  added by navigation or compose actions;
- reports each editor **once** (tracked in a `WeakSet`) so re-scans never
  duplicate callbacks;
- prefers the real editable node over a non-editable `.ark-apa-container`
  wrapper, so the underline layer receives the element it can observe.

The returned function is idempotent: calling it disconnects the observer and
guarantees no further `onEditor` calls.

## Wiring with the underline layer

The callback receives the same kind of `HTMLElement` the content script already
observes for `[contenteditable]`. The shipped content entry
(`apps/extension/content/entry.ts`) mounts the observer and passes each editor to
the controller's `registerEditor(editor)` / `unregisterEditor(editor)` API:

```ts
import { observeGmailCompose } from '@quill/extension/gmail';
import { registerEditor } from '../content';

const stop = observeGmailCompose((editor) => registerEditor(editor));
// On teardown: stop(); unregisterEditor(editor);
```

`registerEditor` makes the compose editor the active field so local checks,
underlines and suggestion cards behave exactly as for a native textarea. Native
editable-field detection and the observer both dedupe by element, so one editor
is never registered twice. This module intentionally does not import
content-script internals, so it stays standalone and independently testable.

## Privacy / constraints

- No `fetch`, `XMLHttpRequest`, WebSockets, or any other network code.
- No AI models or SDKs; no AI seam is touched here.
- No use of Chrome APIs beyond what the host page exposes; messaging to the
  background worker remains the responsibility of the content/background
  integration.
