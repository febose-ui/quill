/**
 * Self-contained styles for the floating suggestion card and its undo toast.
 *
 * The card is injected into arbitrary third-party pages, so the stylesheet is
 * shipped as a string and inserted once into <head>. Every selector is scoped
 * to `.quill-suggestion-card` / `.quill-undo-toast`, the tokens are namespaced
 * with `--quill-*`, and there are no remote fonts, images or network calls.
 *
 * The token names and values match the side panel and popup stylesheets.
 */

export const CARD_STYLE_ID = 'quill-card-styles';

/** Tokens + component rules. Kept as one string so injection is atomic. */
export const CARD_CSS = `
.quill-suggestion-card,
.quill-undo-toast {
  --quill-space-1: 4px;
  --quill-space-2: 8px;
  --quill-space-3: 12px;
  --quill-space-4: 16px;
  --quill-space-5: 24px;
  --quill-text-xs: 11px;
  --quill-text-sm: 12px;
  --quill-text-md: 13px;
  --quill-text-lg: 15px;
  --quill-line-height: 1.45;
  --quill-radius-sm: 4px;
  --quill-radius-md: 8px;
  --quill-radius-pill: 999px;
  --quill-surface: #ffffff;
  --quill-surface-alt: #f9fafb;
  --quill-surface-sunken: #f2f4f7;
  --quill-text: #1f2933;
  --quill-text-muted: #667085;
  --quill-border: #e4e7eb;
  --quill-border-strong: #cbd2d9;
  --quill-accent: #2563eb;
  --quill-accent-contrast: #ffffff;
  --quill-accent-soft: #eff4ff;
  --quill-focus: #2563eb;
  --quill-severity-error-bg: #fee4e2;
  --quill-severity-error-text: #b42318;
  --quill-severity-warning-bg: #fef0c7;
  --quill-severity-warning-text: #b54708;
  --quill-severity-suggestion-bg: #d1e9ff;
  --quill-severity-suggestion-text: #175cd3;
  --quill-shadow: 0 6px 20px rgba(16, 24, 40, 0.16);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: var(--quill-text-md);
  line-height: var(--quill-line-height);
  color: var(--quill-text);
}
.quill-suggestion-card[data-theme='dark'],
.quill-undo-toast[data-theme='dark'] {
  --quill-surface: #141922;
  --quill-surface-alt: #1b2230;
  --quill-surface-sunken: #232c3b;
  --quill-text: #e6edf6;
  --quill-text-muted: #9aa8bd;
  --quill-border: #2d3a4d;
  --quill-border-strong: #3d4e66;
  --quill-accent: #7aa2ff;
  --quill-accent-contrast: #0b1220;
  --quill-accent-soft: #1c2a45;
  --quill-focus: #9dbaff;
  --quill-severity-error-bg: #4a1d1d;
  --quill-severity-error-text: #ffb4ab;
  --quill-severity-warning-bg: #4a3312;
  --quill-severity-warning-text: #ffd48a;
  --quill-severity-suggestion-bg: #12304f;
  --quill-severity-suggestion-text: #a6c8ff;
  --quill-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
}

.quill-suggestion-card {
  width: 288px;
  max-width: calc(100vw - 24px);
  padding: var(--quill-space-3);
  border: 1px solid var(--quill-border);
  border-radius: var(--quill-radius-md);
  background: var(--quill-surface);
  box-shadow: var(--quill-shadow);
  display: flex;
  flex-direction: column;
  gap: var(--quill-space-2);
  /* Absolutely positioned by the caller: no page reflow when it opens. */
  contain: layout paint;
  animation: quill-card-in 120ms ease-out;
}
@keyframes quill-card-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .quill-suggestion-card,
  .quill-undo-toast {
    animation: none !important;
    transition: none !important;
  }
}

.quill-card-header {
  display: flex;
  align-items: center;
  gap: var(--quill-space-2);
  flex-wrap: wrap;
}
.quill-card-category {
  font-size: var(--quill-text-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--quill-text-muted);
}
.quill-card-title {
  font-size: var(--quill-text-md);
  flex: 1;
}
.quill-card-position {
  font-size: var(--quill-text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--quill-text-muted);
}
.quill-card-close {
  margin-left: auto;
  min-width: 24px;
  min-height: 24px;
  border: 1px solid transparent;
  border-radius: var(--quill-radius-sm);
  background: transparent;
  color: var(--quill-text-muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.quill-card-nav {
  display: flex;
  gap: var(--quill-space-2);
}

.quill-suggestion-card button {
  padding: var(--quill-space-1) var(--quill-space-2);
  border-radius: var(--quill-radius-sm);
  font: inherit;
  font-size: var(--quill-text-sm);
  cursor: pointer;
  transition: background-color 120ms ease-out, border-color 120ms ease-out;
}
.quill-suggestion-card button:focus-visible,
.quill-undo-toast button:focus-visible {
  outline: 2px solid var(--quill-focus);
  outline-offset: 2px;
}
.quill-suggestion-card button:disabled {
  opacity: 0.5;
  cursor: default;
}
.quill-card-prev,
.quill-card-next,
.quill-card-ignore,
.quill-card-ignore-everywhere,
.quill-card-add-dictionary {
  border: 1px solid var(--quill-border-strong);
  background: var(--quill-surface);
  color: var(--quill-text);
}
.quill-card-replacements {
  display: flex;
  flex-wrap: wrap;
  gap: var(--quill-space-2);
}
.quill-card-accept {
  border: 1px solid var(--quill-accent);
  background: var(--quill-accent-soft);
  color: var(--quill-accent);
  font-weight: 600;
}
.quill-card-accept:hover {
  background: var(--quill-accent);
  color: var(--quill-accent-contrast);
}
.quill-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--quill-space-2);
  border-top: 1px solid var(--quill-border);
  padding-top: var(--quill-space-2);
}
.quill-card-message {
  margin: 0;
  font-size: var(--quill-text-sm);
  color: var(--quill-text);
  min-height: calc(var(--quill-line-height) * var(--quill-text-sm));
}
.quill-card-original {
  align-self: flex-start;
  padding: 2px var(--quill-space-1);
  border-radius: var(--quill-radius-sm);
  background: var(--quill-surface-sunken);
  font-size: var(--quill-text-sm);
}
.quill-card-rewrite {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--quill-space-2);
  padding-top: var(--quill-space-2);
  border-top: 1px solid var(--quill-border);
  font-size: var(--quill-text-xs);
  color: var(--quill-text-muted);
}
.quill-card-rewrite-status {
  font-variant-numeric: tabular-nums;
}
.quill-card-shortcuts {
  margin: 0;
  font-size: var(--quill-text-xs);
  color: var(--quill-text-muted);
}

.quill-undo-toast {
  position: fixed;
  right: var(--quill-space-4);
  bottom: var(--quill-space-4);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  gap: var(--quill-space-3);
  padding: var(--quill-space-2) var(--quill-space-3);
  border: 1px solid var(--quill-border);
  border-radius: var(--quill-radius-md);
  background: var(--quill-surface);
  box-shadow: var(--quill-shadow);
  font-size: var(--quill-text-sm);
  animation: quill-card-in 120ms ease-out;
}
.quill-undo-button {
  border: 1px solid var(--quill-accent);
  background: var(--quill-accent);
  color: var(--quill-accent-contrast);
  font-weight: 600;
}
.quill-undo-dismiss {
  border: 1px solid transparent;
  background: transparent;
  color: var(--quill-text-muted);
}
`;

/** Insert the scoped stylesheet once, no matter how many cards are mounted. */
export function ensureCardStyles(): void {
  if (document.getElementById(CARD_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = CARD_STYLE_ID;
  style.textContent = CARD_CSS;
  document.head.appendChild(style);
}
