# Google Docs prototype (task 11)

Google Docs paints the document onto `<canvas>`. A normal content-script
underliner has no text nodes to decorate, so this folder implements **side-panel
mode** instead. Full reasoning, alternatives and limits are in
`docs/DECISIONS.md`.

```ts
import { createGdocsAdapter, type GdocsSnapshot } from '@quill/extension/gdocs';

const adapter = createGdocsAdapter({
  check: (text) => localChecker.check(text).issues, // injected by the lead; no import here
  onSnapshot: (snapshot: GdocsSnapshot) => renderSidePanel(snapshot),
});
adapter.start(); // false outside docs.google.com/document/d/<id>
// ... adapter.stop();
```

What it does:

- reads the document from Docs' accessible DOM copy (annotated canvas or legacy
  HTML renderer), falling back to the user's selection mirrored in Docs' hidden
  input iframe;
- runs an **injected** local checker and maps issues to panel rows with a
  context snippet (`before`, `original`, `after`) - no canvas underlines;
- exposes `AI_STATUS_LABEL` = `AI not connected` for the panel's AI area;
- provides pure `planSelection` / `buildFixPlan` / `relocate` helpers so a fix can
  later be applied through Docs' own Find + input handling (undo-safe).

Everything is read-only and offline. There is no `fetch`, XHR, WebSocket, SDK,
or network code in this folder, and no child-frame interference.
