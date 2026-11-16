# W8 — full-sentence rewrite card

A DOM card that exposes Quill's single AI seam in the UI. It accepts a `Provider`
and renders whatever string the provider returns. The shipped `NullProvider`
resolves to the literal `"AI not connected"`, which is also the card's initial
placeholder state. There is no model, SDK, network call or server here.

## Usage

```ts
import { renderRewriteCard } from './rewrite';

// Uses the shipped NullProvider by default -> displays "AI not connected".
const controller = renderRewriteCard({
  text: 'This sentence needs work.',
  container: document.body,
});

// Tests (or a future lead-controlled provider) can inject their own:
const injected = renderRewriteCard({
  text: 'This sentence needs work.',
  provider: myProvider, // implements Provider from @quill/core/ai/Provider
  style: 'formal',
});
await injected.rewrite(); // displays provider.rewrite(text, style)
await injected.tone(); // displays provider.tone(text)
injected.dispose();
```

The controller exposes `element`, `style`, `state`, `rewrite()`, `tone()` and
`dispose()`. Provider rejections are caught and surfaced in the card's error
region — `rewrite()` / `tone()` never throw. Stale responses are ignored so the
newest request wins.

## Note for the lead

The AI seam is imported as `@quill/core/ai/Provider`. The bare `@quill/core/ai`
specifier named in the task does not resolve in this worktree (the folder has no
`index.ts`), so the concrete module path is used instead.
