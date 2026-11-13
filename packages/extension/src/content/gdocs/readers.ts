// The three ways Quill reads a Google Docs document, in the order they are tried:
//   (a) text the page exposes in the DOM (annotated canvas / legacy HTML renderer)
//   (b) the document's own plain-text export (same-origin fetch, last autosave)
//   (c) the user's selection, which Docs mirrors into its hidden text-event iframe
// Only what the page exposes is read; nothing pretends to be another extension.
import { SEL, TIMING } from "./selectors";
import { docIdFromPath, normalizeDocText } from "./text";

export type SourceKind = "dom-annotated" | "dom-legacy" | "export" | "selection";

/** What DocState.source says (shown in the side panel). */
export const SOURCE_LABEL: Record<SourceKind, string> = {
  "dom-annotated": "Page text (Docs accessibility layer)",
  "dom-legacy": "Page text (Docs HTML layout)",
  export: "Saved document text (export)",
  selection: "Selected text only",
};

// ---------------------------------------------------------------- (a) DOM

/**
 * Works when Docs renders an accessible copy of the text: the annotated canvas
 * (SVG groups with role="paragraph" whose runs carry the text in aria-label)
 * or the legacy HTML renderer (.kix-paragraphrenderer / .kix-lineview). Plain
 * canvas rendering (Docs' default) exposes neither, and this returns null.
 * Docs renders pages lazily, so in a long document this may cover only the
 * pages that have been rendered.
 */
export function readDomText(doc: Document = document): { kind: "dom-annotated" | "dom-legacy"; text: string } | null {
  const groups = doc.querySelectorAll(SEL.annotatedParagraph);
  if (groups.length) {
    const paras = Array.from(groups, (g) => Array.from(g.querySelectorAll(SEL.annotatedRun), (r) => r.getAttribute("aria-label") ?? "").join(""));
    return { kind: "dom-annotated", text: normalizeDocText(paras.join("\n")) };
  }
  const runs = doc.querySelectorAll(SEL.annotatedRunLoose);
  if (runs.length) {
    // No paragraph grouping: each parent element is one paragraph.
    const paras: string[] = [];
    let parent: Element | null = null;
    for (const r of Array.from(runs)) {
      if (r.parentElement !== parent) { paras.push(""); parent = r.parentElement; }
      paras[paras.length - 1] += r.getAttribute("aria-label") ?? "";
    }
    return { kind: "dom-annotated", text: normalizeDocText(paras.join("\n")) };
  }
  const legacy = doc.querySelectorAll(SEL.legacyParagraph);
  if (legacy.length) {
    const paras = Array.from(legacy, (p) => {
      const words = p.querySelectorAll(SEL.legacyWord);
      return words.length ? Array.from(words, (w) => w.textContent ?? "").join("") : (p.textContent ?? "");
    });
    return { kind: "dom-legacy", text: normalizeDocText(paras.join("\n")) };
  }
  const lines = doc.querySelectorAll(SEL.legacyLine);
  if (lines.length) {
    return { kind: "dom-legacy", text: normalizeDocText(Array.from(lines, (l) => l.textContent ?? "").join("\n")) };
  }
  return null;
}

// ---------------------------------------------------------------- (b) export

export type ExportResult =
  | { ok: true; text: string }
  | { ok: false; error: string; status?: number; offline?: boolean };

export function exportUrl(loc: Pick<Location, "origin" | "pathname"> = location): string | null {
  const d = docIdFromPath(loc.pathname);
  return d ? `${loc.origin}${d.prefix}/d/${d.id}/export?format=txt` : null;
}

/**
 * Works for any document the signed-in user may download: Docs serves the last
 * autosaved text (usually a few seconds behind typing). Fails with 401/403 for
 * view-only documents whose owner disabled download/copy, when signed out
 * (redirect to a login page), and offline.
 */
export async function readExport(loc: Pick<Location, "origin" | "pathname"> = location): Promise<ExportResult> {
  const url = exportUrl(loc);
  if (!url) return { ok: false, error: "This page isn't a Google Docs document URL." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMING.exportTimeoutMs);
  try {
    const res = await fetch(url, { credentials: "include", cache: "no-store", redirect: "follow", signal: ctrl.signal });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, error: "Google Docs won't export this document (view-only, or the owner turned off downloading)." };
    }
    if (res.status === 404) return { ok: false, status: 404, error: "Google Docs couldn't find this document for export." };
    if (!res.ok) return { ok: false, status: res.status, error: `Google Docs export failed (HTTP ${res.status}).` };
    const type = res.headers.get("content-type") ?? "";
    if (/html/i.test(type) || /accounts\.google\.com|ServiceLogin/.test(res.url)) {
      return { ok: false, status: res.status, error: "Google Docs export needs you to be signed in." };
    }
    return { ok: true, text: normalizeDocText(await res.text()) };
  } catch (e) {
    if (ctrl.signal.aborted) return { ok: false, offline: true, error: "Google Docs export timed out." };
    return { ok: false, offline: true, error: `Couldn't reach Google Docs to read the document (${String((e as Error)?.message ?? e)}).` };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- (c) selection

export function textEventIframe(doc: Document = document): HTMLIFrameElement | null {
  return doc.querySelector<HTMLIFrameElement>(SEL.textEventIframe);
}

/** The contenteditable Docs routes typing/paste through (same-origin iframe). */
export function textEventTarget(doc: Document = document): { frame: HTMLIFrameElement; doc: Document; el: HTMLElement } | null {
  const frame = textEventIframe(doc);
  let idoc: Document | null = null;
  try { idoc = frame?.contentDocument ?? null; } catch { idoc = null; }
  if (!frame || !idoc?.body) return null;
  const el = idoc.querySelector<HTMLElement>(SEL.textEventEditable) ?? idoc.body;
  return { frame, doc: idoc, el };
}

/**
 * Works whenever the user has text selected: Docs copies the selected content
 * into the text-event iframe's contenteditable (so native copy works). Returns
 * null when nothing is selected.
 */
export function readSelectionText(doc: Document = document): string | null {
  const t = textEventTarget(doc);
  if (!t) return null;
  const raw = (t.el as HTMLElement).innerText ?? t.el.textContent ?? "";
  const text = normalizeDocText(raw);
  return text.trim() ? text : null;
}
