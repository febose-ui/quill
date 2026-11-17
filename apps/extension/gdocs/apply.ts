/**
 * Applying a fix in Google Docs - the second half of the Y3 integration.
 *
 * Docs ignores most synthetic keystrokes, so applying a planned fix is a
 * best-effort attempt through Docs' own hidden input sink. When that path is
 * blocked (the normal case on current Docs), we copy the replacement to the
 * clipboard with the browser's *local* Clipboard API and let the user paste it.
 * There is no network access, no model and no document mutation outside an
 * explicit, user-triggered fix.
 */
import { textEventTarget } from './text';
import type { FixPlan } from './logic';

/** Minimal local clipboard surface so tests can inject a stub (or `null`). */
export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/**
 * Attempt to drive Docs' own input path for a planned fix. Returns true only
 * when the hidden sink is present and the local insert actually changed it.
 * Tests inject a stub to force "synthetic input blocked" or "applied".
 */
export type DocsInputDriver = (plan: FixPlan, doc: Document) => boolean | Promise<boolean>;

/** Wording shown in the panel whenever the automatic path is blocked. */
export const COPY_HINT = 'copy and paste yourself';

/** Resolve the local clipboard, honouring an explicit (possibly `null`) override. */
function resolveClipboard(override?: ClipboardLike | null): ClipboardLike | null {
  if (override !== undefined) return override;
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null;
  return navigator.clipboard;
}

/** Copy text to the clipboard if one is available; never throws. */
export async function copyReplacement(
  text: string,
  clipboard?: ClipboardLike | null,
): Promise<boolean> {
  const writer = resolveClipboard(clipboard);
  if (!writer || typeof writer.writeText !== 'function') return false;
  try {
    await writer.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Default synthetic-input attempt. Modern Docs ignores injected keystrokes, so
 * this reports success only when the hidden input sink exists AND a local
 * `insertText` command visibly changes that sink. Anything else counts as
 * "blocked", which makes the caller fall back to the clipboard instead of
 * typing blindly into a canvas it cannot verify.
 */
export const defaultDocsInputDriver: DocsInputDriver = (plan, doc): boolean => {
  const target = textEventTarget(doc);
  if (!target) return false;
  if (plan.replacementText === plan.query) return false;
  const { doc: frameDoc, el } = target;
  const execCommand = (
    frameDoc as Document & {
      execCommand?: (commandId: string, showUI?: boolean, value?: string) => boolean;
    }
  ).execCommand;
  if (typeof execCommand !== 'function') return false;

  // Never type blindly into the sink: if the user's selection is not the exact
  // query this plan was built for, the insert would land at whatever caret the
  // sink happens to hold and could corrupt unrelated document text. Returning
  // false sends the caller to the copy-and-paste safety net instead.
  const selection = frameDoc.defaultView?.getSelection();
  const selected = (selection?.toString() ?? '').trim().toLowerCase();
  const expected = plan.query.trim().toLowerCase();
  if (!expected || selected !== expected) return false;

  const before = el.textContent ?? '';
  let inserted = false;
  try {
    el.focus();
    inserted = execCommand.call(frameDoc, 'insertText', false, plan.replacementText);
  } catch {
    inserted = false;
  }
  const after = el.textContent ?? '';
  return inserted && after !== before;
};

export interface FixApplyOptions {
  doc: Document;
  /** The existing FixPlan, or null when no safe window could be planned. */
  plan: FixPlan | null;
  /** Text to copy when the synthetic path is blocked. */
  replacement: string;
  driver?: DocsInputDriver;
  /** Pass `null` to simulate a browser with no clipboard API. */
  clipboard?: ClipboardLike | null;
}

export interface FixApplyResult {
  /** True when the fix was applied through Docs' own input path. */
  applied: boolean;
  /** True when the replacement was copied to the clipboard. */
  copied: boolean;
  /** The replacement text that was applied or copied. */
  text: string;
}

/**
 * Try the planned fix through Docs' input path; if that is blocked, copy the
 * replacement to the clipboard and report it so the caller can show the hint.
 */
export async function applyFixWithFallback(options: FixApplyOptions): Promise<FixApplyResult> {
  const text = options.replacement;
  if (options.plan) {
    const driver = options.driver ?? defaultDocsInputDriver;
    let applied = false;
    try {
      applied = await driver(options.plan, options.doc);
    } catch {
      applied = false;
    }
    if (applied) return { applied: true, copied: false, text };
  }
  const copied = await copyReplacement(text, options.clipboard);
  return { applied: false, copied, text };
}
