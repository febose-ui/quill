import { useRef, useState } from "preact/hooks";
import type { Settings, Snippet } from "../shared/settings";
import { IconPlus, IconX } from "../popup/ui";
import type { ShowToast } from "./toast";
import { mergeSnippets, parseSnippetsFile, serializeSnippets } from "./validate";

type Mutate = (fn: (cur: Settings) => Partial<Settings>) => Promise<Settings>;

const SHORTCUT_RE = /^[a-z0-9][a-z0-9_-]*$/i;

/** Deterministic id from the name; suffixed on collision with existing ids. */
function snippetId(name: string, existing: Snippet[]): string {
  const base = `snip-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "snippet"}`;
  let id = base;
  while (existing.some((s) => s.id === id)) id = `${id}-2`;
  return id;
}

export function Snippets({ snippets, mutate, toast }: { snippets: Snippet[]; mutate: Mutate; toast: ShowToast }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [note, setNote] = useState("");

  const add = () => {
    const n = name.trim().replace(/\s+/g, " ");
    const t = text.replace(/\r\n/g, "\n");
    const sc = shortcut.trim().replace(/^[:;]/, "").toLowerCase();
    if (!n || !t.trim()) return;
    if (snippets.some((s) => s.name.toLowerCase() === n.toLowerCase())) {
      setNote(`“${n}” already exists.`);
      return;
    }
    if (sc && (!SHORTCUT_RE.test(sc) || sc.length > 24)) {
      setNote("Shortcuts are letters, numbers, - or _ (24 characters max).");
      return;
    }
    if (sc && snippets.some((s) => s.shortcut === sc)) {
      setNote(`The shortcut “;${sc}” is already used by “${snippets.find((s) => s.shortcut === sc)?.name}”.`);
      return;
    }
    setNote("");
    setName("");
    setText("");
    setShortcut("");
    void mutate((cur) => {
      const next = [...(cur.snippets ?? []), sc ? { id: snippetId(n, cur.snippets ?? []), name: n, text: t, shortcut: sc } : { id: snippetId(n, cur.snippets ?? []), name: n, text: t }];
      return { snippets: next };
    });
  };

  const remove = (s: Snippet) => {
    void mutate((cur) => ({ snippets: (cur.snippets ?? []).filter((x) => x.id !== s.id) }));
    toast(`Removed “${s.name}”`, { label: "Undo", run: () => void mutate((cur) => ({ snippets: [...(cur.snippets ?? []).filter((x) => x.id !== s.id), s] })) });
  };

  const fileRef = useRef<HTMLInputElement>(null);

  const onImport = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      toast("Couldn't read that file.");
      return;
    }
    const incoming = parseSnippetsFile(text);
    let added = 0;
    let duplicates = 0;
    await mutate((cur) => {
      const m = mergeSnippets(cur.snippets ?? [], incoming);
      added = m.added;
      duplicates = m.duplicates;
      return { snippets: m.list };
    });
    toast(incoming.length === 0 ? "That file has no snippets in it."
      : added === 0 ? "Every snippet in that file already exists."
      : `Imported ${added} new ${added === 1 ? "snippet" : "snippets"}${duplicates ? `, skipped ${duplicates} duplicate${duplicates === 1 ? "" : "s"}` : ""}.`);
  };

  const onExport = () => {
    const blob = new Blob([serializeSnippets(snippets)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "quill-snippets.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <div class="o-snips">
      <div class="o-snips-add">
        <input class="q-input" type="text" value={name} placeholder="Name — e.g. Email address" aria-label="Snippet name"
          data-testid="snip-name" spellcheck={false} autocomplete="off" maxLength={60}
          onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); if (note) setNote(""); }} />
        <input class="q-input o-snip-sc-input" type="text" value={shortcut} placeholder=";shortcut (optional)" aria-label="Snippet shortcut"
          data-testid="snip-shortcut" spellcheck={false} autocomplete="off" maxLength={26}
          onInput={(e) => { setShortcut((e.currentTarget as HTMLInputElement).value); if (note) setNote(""); }} />
      </div>
      <textarea class="q-input o-snip-text" rows={3} value={text} placeholder="What it inserts — press Ctrl/Cmd+Enter to save"
        aria-label="Snippet text" data-testid="snip-text" spellcheck={false}
        onInput={(e) => { setText((e.currentTarget as HTMLTextAreaElement).value); if (note) setNote(""); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }} />
      <div class="o-snips-actions">
        <p class={"o-field-note" + (note ? " is-shown is-error" : "")} role="status">{note}</p>
        <button type="button" class="q-btn q-btn-primary" onClick={add} disabled={!name.trim() || !text.trim()} data-testid="snip-add">
          <IconPlus size={14} /> Add snippet
        </button>
      </div>

      <div class="o-dict-bar">
        <span class="o-count" data-testid="snip-count">{snippets.length} {snippets.length === 1 ? "snippet" : "snippets"}</span>
        <div class="o-dict-actions">
          <button type="button" class="q-btn" onClick={() => fileRef.current?.click()} data-testid="snip-import">Import .txt</button>
          <button type="button" class="q-btn" onClick={onExport} disabled={!snippets.length} data-testid="snip-export">Export .txt</button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={onImport} data-testid="snip-file" />
        </div>
      </div>

      {snippets.length === 0 ? (
        <p class="o-empty">No snippets yet. Save a canned phrase here, then click it in the side panel — or type its `;shortcut` followed by a space in any text field to expand it.</p>
      ) : (
        <ul class="o-snips-list" data-testid="snip-list">
          {snippets.map((s) => (
            <li key={s.id} class="o-snip q-fade-in" data-id={s.id}>
              <div class="o-snip-head">
                <span class="o-snip-name">{s.name}</span>
                {s.shortcut && <code class="o-snip-chip" data-testid="snip-sc">;{s.shortcut}</code>}
                <button type="button" class="o-word-x" onClick={() => remove(s)} aria-label={`Remove ${s.name}`} title="Remove">
                  <IconX size={12} />
                </button>
              </div>
              <p class="o-snip-text">{s.text.split("\n")[0].slice(0, 90)}{s.text.split("\n")[0].length > 90 || s.text.includes("\n") ? "…" : ""}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
