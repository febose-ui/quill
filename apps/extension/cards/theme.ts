/**
 * Local-only theme preference shared by the card, side panel and popup.
 *
 * The system preference is the default. An explicit preference is stored in
 * localStorage (never in chrome.storage, never uploaded) and mirrored onto
 * <html data-quill-theme="light|dark"> so plain CSS can honour the override
 * without any JavaScript in the stylesheet. "system" removes the attribute.
 *
 * No network, no model, no telemetry.
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const QUILL_THEME_KEY = 'quill.theme';

const VALID: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Read the stored preference, falling back to "system" on bad data. */
export function readThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(QUILL_THEME_KEY);
    return VALID.includes(value as ThemePreference) ? (value as ThemePreference) : 'system';
  } catch {
    return 'system';
  }
}

/** Resolve a preference against the current system setting. */
export function resolveTheme(preference: ThemePreference = readThemePreference()): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Apply a preference to the document and persist it. Called by every Quill
 * surface so the override works in the popup, options page, side panel and on
 * pages where a floating card is injected.
 */
export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  try {
    localStorage.setItem(QUILL_THEME_KEY, preference);
  } catch {
    // Storage can be unavailable (e.g. a sandboxed frame); the in-memory
    // override still applies for this document.
  }
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  if (preference === 'system') root.removeAttribute('data-quill-theme');
  else root.setAttribute('data-quill-theme', resolved);
  return resolved;
}

/** Apply the stored preference on load. Safe to call more than once. */
export function initTheme(): ResolvedTheme {
  return applyThemePreference(readThemePreference());
}

/**
 * Theme a floating card: an explicit document override wins, otherwise follow
 * the system. Cards live in third-party documents, so reading the attribute
 * from the host <html> is the only shared channel we need.
 */
export function resolveCardTheme(): ResolvedTheme {
  const override = document.documentElement.getAttribute('data-quill-theme');
  if (override === 'dark' || override === 'light') return override;
  return resolveTheme('system');
}
