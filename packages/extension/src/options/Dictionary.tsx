import { useMemo, useRef, useState } from "preact/hooks";
import type { Settings } from "../shared/settings";
import { IconPlus, IconSearch, IconX } from "../popup/ui";
import type { ShowToast } from "./toast";
import { filterWords, mergeWords, parseDictionary, serializeDictionary } from "./validate";

type Mutate = (fn: (cur: Settings) => Partial<Settings>) => Promise<Settings>;

export function Dictionary({ words, mutate, toast }: { words: string[]; mutate: Mutate; toast: ShowToast }) {
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => filterWords(words, query), [words, query]);

  const add = () => {
    const w = draft.trim().replace(/\s+/g, " ");
    if (!w) return;
    if (words.some((x) => x.toLowerCase() === w.toLowerCase())) {
      setNote(`“${w}” is already in your dictionary.`);
      return;
    }
    setNote("");
    setDraft("");
    void mutate((cur) => ({ dictionary: mergeWords(cur.dictionary, [w]).list }));
  };

  const remove = (w: string) => {
    void mutate((cur) => ({ dictionary: cur.dictionary.filter((x) => x !== w) }));
    toast(`Removed “${w}”`, { label: "Undo", run: () => void mutate((cur) => ({ dictionary: mergeWords(cur.dictionary, [w]).list })) });
  };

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
    const incoming = parseDictionary(text);
    let added = 0;
    await mutate((cur) => {
      const m = mergeWords(cur.dictionary, incoming);
      added = m.added;
      return { dictionary: m.list };
    });
    toast(incoming.length === 0 ? "That file has no words in it." : added === 0
      ? "Every word in that file is already in your dictionary."
      : `Imported ${added} new ${added === 1 ? "word" : "words"}.`);
  };

  const onExport = () => {
    const blob = new Blob([serializeDictionary(words)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "quill-dictionary.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <div class="o-dict">
      <div class="o-dict-add">
        <input class="q-input" type="text" value={draft} placeholder="Add a word or name, then press Enter" aria-label="New dictionary word"
          data-testid="dict-input" spellcheck={false} autocomplete="off"
          onInput={(e) => { setDraft((e.currentTarget as HTMLInputElement).value); if (note) setNote(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" class="q-btn q-btn-primary" onClick={add} disabled={!draft.trim()} data-testid="dict-add">
          <IconPlus size={14} /> Add
        </button>
      </div>
      <p class={"o-field-note" + (note ? " is-shown" : "")} role="status">{note}</p>

      <div class="o-dict-bar">
        <span class="o-count" data-testid="dict-count">{words.length} {words.length === 1 ? "word" : "words"}</span>
        <div class="o-dict-actions">
          <button type="button" class="q-btn" onClick={() => fileRef.current?.click()} data-testid="dict-import">Import .txt</button>
          <button type="button" class="q-btn" onClick={onExport} disabled={!words.length} data-testid="dict-export">Export .txt</button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={onImport} data-testid="dict-file" />
        </div>
      </div>

      {words.length > 0 && (
        <label class="o-search">
          <IconSearch size={15} />
          <input type="search" value={query} placeholder="Search your dictionary" aria-label="Search dictionary"
            data-testid="dict-search" onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)} />
        </label>
      )}

      {words.length === 0 ? (
        <p class="o-empty">No words yet. Words you add here, or with “Add to dictionary” on a suggestion, are never flagged as spelling mistakes.</p>
      ) : shown.length === 0 ? (
        <p class="o-empty">No words match “{query.trim()}”.</p>
      ) : (
        <ul class="o-words" data-testid="dict-list">
          {shown.map((w) => (
            <li key={w} class="o-word q-fade-in" data-word={w}>
              <span>{w}</span>
              <button type="button" class="o-word-x" onClick={() => remove(w)} aria-label={`Remove ${w}`} title="Remove">
                <IconX size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
