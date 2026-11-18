import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CitationFields, CitationResponse, CitationSource, CitationStyle } from "../../shared/contract";
import { engine } from "../../shared/client";

// The side panel's own clipboard helper (extension page: clipboardWrite grant
// plus a textarea fallback, mirroring popup/hooks.ts).
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

type FieldDef = { key: keyof CitationFields; label: string; placeholder: string; wide?: boolean };

const FIELDS: Record<CitationSource, FieldDef[]> = {
  web: [
    { key: "authors", label: "Authors", placeholder: "Jane Doe; John Smith", wide: true },
    { key: "title", label: "Page title", placeholder: "How Bees Navigate", wide: true },
    { key: "container", label: "Site name", placeholder: "Nature Notes" },
    { key: "year", label: "Year", placeholder: "2026" },
    { key: "url", label: "URL", placeholder: "https://…", wide: true },
    { key: "accessed", label: "Accessed", placeholder: "2026-11-18" },
  ],
  book: [
    { key: "authors", label: "Authors", placeholder: "Rachel Carson", wide: true },
    { key: "title", label: "Book title", placeholder: "Silent Spring", wide: true },
    { key: "container", label: "Publisher", placeholder: "Houghton Mifflin" },
    { key: "year", label: "Year", placeholder: "1962" },
    { key: "edition", label: "Edition", placeholder: "1st" },
  ],
  journal: [
    { key: "authors", label: "Authors", placeholder: "Maria Chen", wide: true },
    { key: "title", label: "Article title", placeholder: "Sleep and Memory", wide: true },
    { key: "container", label: "Journal", placeholder: "Journal of Neuroscience" },
    { key: "year", label: "Year", placeholder: "2025" },
    { key: "volume", label: "Volume", placeholder: "45" },
    { key: "issue", label: "Issue", placeholder: "3" },
    { key: "pages", label: "Pages", placeholder: "120-135" },
    { key: "doi", label: "DOI", placeholder: "10.1234/…" },
  ],
};

const SOURCE_TABS: { id: CitationSource; label: string }[] = [
  { id: "web", label: "Web page" },
  { id: "book", label: "Book" },
  { id: "journal", label: "Journal" },
];

const STYLE_LABEL: Record<CitationStyle, string> = {
  apa: "APA 7",
  mla: "MLA 9",
  chicago: "Chicago 17",
  harvard: "Harvard",
};

type Result = { status: "idle" } | { status: "loading" } | { status: "ok"; data: CitationResponse } | { status: "error"; error: string; offline: boolean };

export function CitationsCard({ pageTitle, pageUrl }: { pageTitle: string; pageUrl: string }) {
  const [source, setSource] = useState<CitationSource>("web");
  const [fields, setFields] = useState<CitationFields>({});
  const [result, setResult] = useState<Result>({ status: "idle" });
  const [copied, setCopied] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const canCitePage = useMemo(
    () => source === "web" && /^https?:\/\//i.test(pageUrl) && !fields.url,
    [source, pageUrl, fields.url],
  );

  const citeThisPage = async () => {
    const pre: CitationFields = {
      ...fields,
      title: fields.title || pageTitle || "",
      url: pageUrl,
      accessed: new Date().toISOString().slice(0, 10),
    };
    setFields(pre);
    await generate(pre);
  };

  const generate = async (f: CitationFields = fields) => {
    setResult({ status: "loading" });
    const r = await engine({ kind: "citation", body: { source, fields: f } });
    setResult(r.ok ? { status: "ok", data: r.data } : { status: "error", error: r.error, offline: !!r.offline });
  };

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 1600);
    }
  };

  return (
    <section class="sp-section" aria-labelledby="sp-cite-h" data-testid="citations">
      <h2 class="sp-section-title" id="sp-cite-h">Citations</h2>
      <p class="q-faint sp-section-blurb">Formatted APA, MLA, Chicago and Harvard entries — generated locally, no lookup sites.</p>
      <div class="sp-seg sp-cite-tabs" role="tablist" aria-label="Source type">
        {SOURCE_TABS.map((t) => (
          <button
            key={t.id} type="button" role="tab" aria-selected={source === t.id}
            class={`sp-seg-btn${source === t.id ? " is-on" : ""}`} data-source={t.id}
            onClick={() => { setSource(t.id); setResult({ status: "idle" }); }}
          >{t.label}</button>
        ))}
      </div>

      {canCitePage && (
        <button type="button" class="q-btn q-btn-primary sp-cite-page" data-testid="cite-this-page" onClick={() => void citeThisPage()}>
          Cite this page
        </button>
      )}

      <div class="sp-cite-fields" role="presentation">
        {FIELDS[source].map((f) => (
          <label key={f.key} class={`sp-cite-field${f.wide ? " is-wide" : ""}`} data-field={f.key}>
            <span class="sp-cite-label">{f.label}</span>
            <input
              type="text" value={fields[f.key] ?? ""} placeholder={f.placeholder} maxLength={500}
              aria-label={f.label}
              onInput={(e) => setFields((cur) => ({ ...cur, [f.key]: (e.currentTarget as HTMLInputElement).value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void generate({ ...fields }); }
              }}
            />
          </label>
        ))}
      </div>

      <button type="button" class="q-btn sp-cite-go" data-testid="cite-format" onClick={() => void generate()}>Format citations</button>

      {result.status === "loading" && <div class="sp-skel-lines" aria-busy="true" role="status"><span /><span /><span className="short" /></div>}
      {result.status === "error" && (
        <div class="sp-orig-error" role="alert">
          <p>{result.offline ? "Start the Quill engine — citations are formatted by your local engine." : `Couldn’t format: ${result.error}`}</p>
          <button type="button" class="q-btn q-btn-ghost" onClick={() => void generate()}>Try again</button>
        </div>
      )}
      {result.status === "ok" && (
        <div class="sp-cite-results q-fade-in" data-testid="cite-results">
          {result.data.notes.length > 0 && <p class="q-faint sp-cite-notes">{result.data.notes.join(" ")}</p>}
          {result.data.citations.map((c) => (
            <div key={c.style} class="sp-cite-row" data-style={c.style}>
              <div class="sp-cite-head">
                <span class="sp-cite-style">{STYLE_LABEL[c.style]}</span>
                <span class="sp-cite-actions">
                  <button type="button" class="sp-link-btn" data-copy="bibliography"
                    onClick={() => void copy(`${c.style}-bib`, c.bibliography)}>{copied === `${c.style}-bib` ? "Copied" : "Copy entry"}</button>
                  <button type="button" class="sp-link-btn" data-copy="in-text"
                    onClick={() => void copy(`${c.style}-intext`, c.inText)}>{copied === `${c.style}-intext` ? "Copied" : "Copy in-text"}</button>
                </span>
              </div>
              <p class="sp-cite-text">{c.bibliography}</p>
              <p class="q-faint sp-cite-intext">In text: {c.inText}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
