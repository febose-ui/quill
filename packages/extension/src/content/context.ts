// Shared contract between the content-script modules:
//   inline/      underlines, badge, hover card, check scheduling   (startInline)
//   rewrite/     selection toolbar, AI rewrite, generate reply     (startRewrite)
//   snippets/    `;shortcut` snippet expansion in any field       (startSnippets)
//   autocorrect/ curated typo fixes as a word completes           (startAutoCorrect)
//   gdocs/       Google Docs sidebar mode                          (startGoogleDocs)
import type { FieldAdapter } from "./adapters/types";
import type { DocState, PanelCommand } from "../shared/messages";
import type { Settings } from "../shared/settings";
import type { UiRoot } from "./ui/root";

/** What the inline module exposes about one managed field. */
export interface FieldSessionHandle {
  readonly adapter: FieldAdapter;
  readonly id: string;
  /** Ask for a fresh full check now (e.g. after a rewrite was applied). */
  recheck(): void;
}

export interface ContentContext {
  ui: UiRoot;
  /** Always the latest settings (kept in sync with chrome.storage). */
  readonly settings: Settings;
  /** True when Quill is enabled for this site. */
  readonly active: boolean;
  onSettings(cb: (s: Settings) => void): () => void;
  /** Session for the field containing `el` (creating it if needed), or null if not an editable field. */
  sessionFor(el: Element | null): FieldSessionHandle | null;
  /** The field the user interacted with most recently, if still in the page. */
  activeSession(): FieldSessionHandle | null;
  /** Send this frame's DocState to the service worker (throttled; null clears). */
  publishState(state: DocState | null): void;
  /** Ask the service worker to open the side panel (needs a user gesture). */
  openSidePanel(): Promise<boolean>;
}

/** Every module returns one of these. */
export interface ContentController {
  /** Handle a side-panel command; return undefined if not handled by this module. */
  handleCommand?(cmd: PanelCommand): Promise<unknown> | undefined;
  /** Re-send DocState (service worker restarted / panel opened). */
  republish?(): void;
  /** Settings changed (site disabled, theme, dictionary, ...). */
  onSettings?(s: Settings): void;
  destroy(): void;
}

export function isGoogleDocs(loc: Location = location): boolean {
  return loc.hostname === "docs.google.com" && loc.pathname.startsWith("/document/");
}

/** A frame nested inside a Google Docs document (e.g. its hidden text-event iframe, which is about:blank). */
export function isGoogleDocsChildFrame(win: Window = window): boolean {
  if (win === win.top) return false;
  try {
    if (win.frameElement?.classList.contains("docs-texteventtarget-iframe")) return true;
  } catch { /* cross-origin frameElement access */ }
  try {
    return !!win.top && isGoogleDocs(win.top.location);
  } catch {
    return false; // cross-origin top: not reachable, so not a Docs-owned blank frame
  }
}
