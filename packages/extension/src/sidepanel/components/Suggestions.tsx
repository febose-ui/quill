import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Category, Suggestion } from "../../shared/contract";
import { CATEGORIES } from "../../shared/contract";
import type { DocState, PanelCommand } from "../../shared/messages";
import { CATEGORY_META } from "../../shared/categories";
import { engine } from "../../shared/client";
import type { CommandOutcome } from "../connection";
import { CheckIcon, RefreshIcon } from "./icons";
import { countByCategory, groupSuggestions, isFixable, isSingleWord, previewOf, replacementLabel } from "../format";

/** Must match the .sp-item transition in sidepanel.css. */
export const LEAVE_MS = 240;
export const UNDO_HINT = "Press Ctrl/Cmd+Z in the text box to undo";

type Filter = "all" | Category;
type Explain =
  | { status: "loading"; text?: string; why?: string }
  | { status: "ok"; text: string; why?: string; example?: string }
  | { status: "error"; error: string };

export type SuggestionsProps = {
  state: DocState;
  send: (cmd: PanelCommand) => boolean;
  onResult: (cb: (r: CommandOutcome) => void) => () => void;
  busy: boolean;
  /** Show (or clear) a short hint above the list; it outlives this component (e.g. after "Fix all" empties it). */
  onNotice: (text: string | null) => void;
};

const MUTATING: PanelCommand["kind"][] = ["apply", "dismiss", "addToDictionary", "fixAll", "undoFixAll"];

export function Suggestions({ state, send, onResult, busy, onNotice }: SuggestionsProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [explain, setExplain] = useState<Record<string, Explain>>({});
  const [openExplain, setOpenExplain] = useState<ReadonlySet<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<{ id: string; at: number } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Forget hidden ids once the page no longer reports them.
  const present = useMemo(() => new Set(state.suggestions.map((s) => s.id)), [state.suggestions]);
  const presentRef = useRef(present);
  presentRef.current = present;
  useEffect(() => {
    const keep = (set: ReadonlySet<string>) => {
      const next = new Set([...set].filter((id) => present.has(id)));
      return next.size === set.size ? set : next;
    };
    setLeaving(keep);
    setGone(keep);
  }, [present]);

  // A mutating command failed: bring back whatever we optimistically hid.
  // An undo succeeded: the same suggestions (same ids) are about to come back.
  useEffect(() => onResult((r) => {
    if (r.ok ? r.kind !== "undoFixAll" : r.kind && !MUTATING.includes(r.kind)) return;
    setLeaving(new Set());
    setGone(new Set());
    onNotice(null);
  }), [onResult]);

  const visible = state.suggestions.filter((s) => !gone.has(s.id));
  const live = visible.filter((s) => !leaving.has(s.id));
  const counts = countByCategory(live);
  const groups = groupSuggestions(filter === "all" ? visible : visible.filter((s) => s.category === filter));
  const fixableCorrectness = live.filter((s) => s.category === "correctness" && isFixable(s));
  const ordered = groups.flatMap((g) => g.items).filter((s) => !leaving.has(s.id));
  const tabStop = ordered.find((s) => s.id === activeId)?.id ?? ordered[0]?.id ?? null;

  const hide = (ids: string[]) => {
    if (!ids.length) return;
    setLeaving((cur) => new Set([...cur, ...ids]));
    timers.current.push(setTimeout(() => {
      // Ids the page already dropped need no hiding; remembering them would keep
      // the suggestion hidden when an undo brings it back.
      const still = ids.filter((id) => presentRef.current.has(id));
      if (still.length) setGone((cur) => new Set([...cur, ...still]));
    }, LEAVE_MS));
    if (expanded && ids.includes(expanded)) setExpanded(null);
  };

  const focusHead = (id: string | null) => {
    if (!id) return;
    setActiveId(id);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-sid="${CSS.escape(id)}"] .sp-card-head`)?.focus());
  };
  const neighbour = (id: string) => {
    const i = ordered.findIndex((s) => s.id === id);
    return ordered[i + 1]?.id ?? ordered[i - 1]?.id ?? null;
  };

  const focusInPage = (id: string) => {
    const now = Date.now();
    if (lastFocus.current && lastFocus.current.id === id && now - lastFocus.current.at < 1500) return;
    lastFocus.current = { id, at: now };
    send({ kind: "focus", suggestionId: id });
  };

  const accept = (s: Suggestion, replacementIndex = 0, moveFocus = false) => {
    if (!isFixable(s)) return;
    const next = moveFocus ? neighbour(s.id) : null;
    if (send({ kind: "apply", suggestionId: s.id, replacementIndex })) { hide([s.id]); if (moveFocus) focusHead(next); }
  };
  const dismiss = (s: Suggestion, moveFocus = false, mute = false) => {
    const next = moveFocus ? neighbour(s.id) : null;
    const cmd: PanelCommand = mute
      ? { kind: "dismiss", suggestionId: s.id, mute: true }
      : { kind: "dismiss", suggestionId: s.id };
    if (send(cmd)) { hide([s.id]); if (moveFocus) focusHead(next); }
  };
  const neverShow = (s: Suggestion) => dismiss(s, false, true);
  const addWord = (s: Suggestion) => {
    const word = s.original.trim();
    if (send({ kind: "addToDictionary", word, suggestionId: s.id })) {
      // The page drops every suggestion for this word once it's in the dictionary.
      hide(live.filter((x) => x.category === "correctness" && x.original.trim().toLowerCase() === word.toLowerCase()).map((x) => x.id));
    }
  };
  const fixAll = () => {
    if (send({ kind: "fixAll", category: "correctness" })) {
      hide(fixableCorrectness.map((s) => s.id));
      onNotice(UNDO_HINT);
    }
  };
  const toggle = (s: Suggestion) => {
    setActiveId(s.id);
    if (expanded === s.id) { setExpanded(null); return; }
    setExpanded(s.id);
    focusInPage(s.id);
  };
  const learnMore = (s: Suggestion) => {
    const open = openExplain.has(s.id);
    setOpenExplain((cur) => { const n = new Set(cur); if (open) n.delete(s.id); else n.add(s.id); return n; });
    // Always ask the engine (like the inline card) so the deterministic why and
    // example rows appear; a suggestion's own explanation renders immediately
    // in the meantime and is upgraded by the engine's answer.
    if (open || explain[s.id]?.status === "ok" || explain[s.id]?.status === "loading") return;
    // The suggestion's own explanation renders immediately while the engine
    // is asked for the deterministic why/example rows and a fresh paragraph.
    setExplain((cur) => ({
      ...cur,
      [s.id]: {
        status: "loading",
        ...(s.explanation ? { text: s.explanation } : {}),
        ...(s.message ? { why: s.message } : {}),
      },
    }));
    void engine({ kind: "explain", body: { text: state.text, suggestion: s } }).then((r) => {
      setExplain((cur) => ({ ...cur, [s.id]: r.ok ? { status: "ok", text: r.data.explanation, ...(r.data.why ? { why: r.data.why } : {}), ...(r.data.example ? { example: r.data.example } : {}) } : { status: "error", error: r.error } }));
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, [contenteditable]")) return;
    const card = t.closest<HTMLElement>("[data-sid]");
    if (!card) return;
    const id = card.dataset.sid!;
    const s = visible.find((x) => x.id === id);
    if (!s) return;
    const i = ordered.findIndex((x) => x.id === id);
    const mod = e.ctrlKey || e.metaKey || e.altKey;
    let target: string | null | undefined;
    switch (e.key) {
      case "ArrowDown": target = ordered[Math.min(ordered.length - 1, i + 1)]?.id; break;
      case "ArrowUp": target = ordered[Math.max(0, i - 1)]?.id; break;
      case "Home": target = ordered[0]?.id; break;
      case "End": target = ordered[ordered.length - 1]?.id; break;
      case "Escape": if (expanded) { e.preventDefault(); setExpanded(null); focusHead(id); } return;
      case "a": case "A": if (!mod) { e.preventDefault(); accept(s, 0, true); } return;
      case "d": case "D": if (!mod) { e.preventDefault(); dismiss(s, true); } return;
      default: return;
    }
    e.preventDefault();
    if (target) focusHead(target);
  };

  const total = live.length;
  return (
    <section class="sp-suggestions" aria-label="Suggestions">
      <div class="sp-filters" role="toolbar" aria-label="Filter suggestions by category">
        <FilterPill label="All" count={total} pressed={filter === "all"} onClick={() => setFilter("all")} />
        {CATEGORIES.map((c) => (
          <FilterPill key={c} label={CATEGORY_META[c].label} count={counts[c]} color={CATEGORY_META[c].color} pressed={filter === c} onClick={() => setFilter(c)} />
        ))}
      </div>

      <div class="sp-toolbar">
        {fixableCorrectness.length > 0 ? (
          <button type="button" class="q-btn q-btn-primary sp-fixall" onClick={fixAll} data-testid="fix-all">
            <CheckIcon /> Fix all correctness ({fixableCorrectness.length})
          </button>
        ) : <span class="sp-toolbar-note">{total ? `${total} suggestion${total === 1 ? "" : "s"}` : ""}</span>}
        <button type="button" class="q-btn q-btn-ghost sp-improve" data-testid="improve-all"
          title="Rewrite the whole field with AI"
          onClick={() => send({ kind: "improveAll" })}>Improve it</button>
        <button type="button" class="q-btn q-btn-ghost sp-recheck" onClick={() => send({ kind: "recheck" })} disabled={busy} aria-label="Check again">
          <RefreshIcon spinning={busy} /> Check again
        </button>
      </div>

      <div class="sp-list" role="group" aria-label="Suggestion cards" ref={listRef} onKeyDown={onKeyDown}>
        {groups.map((g) => {
          const groupLeaving = g.items.every((s) => leaving.has(s.id));
          return (
            <div key={g.category} class="sp-group">
              <div class={`sp-item sp-group-head${groupLeaving ? " is-leaving" : ""}`}>
                <div class="sp-item-inner">
                  <h2 class="sp-group-title" style={{ "--cat": CATEGORY_META[g.category].color }}>
                    <span class="sp-dot" aria-hidden="true" />
                    {CATEGORY_META[g.category].label}
                    <span class="sp-group-count">{g.items.filter((s) => !leaving.has(s.id)).length}</span>
                    <span class="sp-group-blurb">{CATEGORY_META[g.category].blurb}</span>
                  </h2>
                </div>
              </div>
              <div class="sp-group-items" role="list" aria-label={CATEGORY_META[g.category].label}>
              {g.items.map((s) => (
                <Card
                  key={s.id} s={s} expanded={expanded === s.id} leaving={leaving.has(s.id)} tabbable={tabStop === s.id}
                  explainOpen={openExplain.has(s.id)} explain={explain[s.id]}
                  onToggle={() => toggle(s)} onHover={() => focusInPage(s.id)} onFocus={() => setActiveId(s.id)}
                  onAccept={(i) => accept(s, i)} onDismiss={() => dismiss(s)} onNeverShow={() => neverShow(s)} onAddWord={() => addWord(s)} onLearnMore={() => learnMore(s)}
                />
              ))}
              </div>
            </div>
          );
        })}
        {filter === "all" && visible.length === 0 && <p class="sp-filter-empty q-faint" role="status">All caught up — rechecking…</p>}
        {filter !== "all" && groups.length === 0 && (
          <p class="sp-filter-empty q-faint">No {CATEGORY_META[filter].label.toLowerCase()} suggestions.</p>
        )}
      </div>
      {total > 0 && <p class="sp-keys q-faint" aria-hidden="true">↑↓ move · Enter expand · A accept · D dismiss</p>}
    </section>
  );
}

function FilterPill({ label, count, color, pressed, onClick }: { label: string; count: number; color?: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button" class={`sp-pill${count === 0 ? " is-zero" : ""}`} aria-pressed={pressed} onClick={onClick}
      style={color ? { "--cat": color } : undefined} aria-label={`${label}: ${count}`}
    >
      {color && <span class="sp-dot" aria-hidden="true" />}
      {label}
      <span class="sp-pill-count">{count}</span>
    </button>
  );
}

type CardProps = {
  s: Suggestion; expanded: boolean; leaving: boolean; tabbable: boolean; explainOpen: boolean; explain?: Explain;
  onToggle(): void; onHover(): void; onFocus(): void; onAccept(i: number): void; onDismiss(): void; onNeverShow(): void; onAddWord(): void; onLearnMore(): void;
};

function Card({ s, expanded, leaving, tabbable, explainOpen, explain, onToggle, onHover, onFocus, onAccept, onDismiss, onNeverShow, onAddWord, onLearnMore }: CardProps) {
  const meta = CATEGORY_META[s.category];
  const p = previewOf(s);
  const headId = `sp-h-${s.id}`;
  const bodyId = `sp-b-${s.id}`;
  return (
    <div class={`sp-item${leaving ? " is-leaving" : ""}`} role="listitem" aria-hidden={leaving || undefined}>
      <div class="sp-item-inner">
        <article
          class={`sp-card${expanded ? " is-open" : ""}`} data-sid={s.id} data-category={s.category}
          style={{ "--cat": meta.color, "--cat-soft": meta.soft }} onMouseEnter={onHover}
        >
          <button
            type="button" class="sp-card-head" id={headId} aria-expanded={expanded} aria-controls={bodyId}
            tabIndex={tabbable ? 0 : -1} onClick={onToggle} onFocus={onFocus}
            aria-label={`${meta.label}: ${s.title}. ${p.to === null ? `“${s.original}”` : `“${s.original}” to “${p.to}”`}`}
          >
            <span class="sp-dot" aria-hidden="true" />
            <span class="sp-card-title">{s.title}</span>
            <span class="sp-card-preview" aria-hidden="true">
              <span class={p.to !== null ? "sp-from is-struck" : "sp-from"}>{p.from}</span>
              {p.to !== null && <><span class="sp-arrow">→</span><span class={`sp-to${p.remove ? " is-remove" : ""}`}>{p.to}</span></>}
            </span>
            <svg class="sp-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </button>
          <div class="sp-card-body" id={bodyId} role="region" aria-labelledby={headId} inert={!expanded} aria-hidden={!expanded || undefined} data-open={expanded ? "true" : "false"}>
            <div class="sp-card-body-inner">
              <p class="sp-message">{s.message}</p>
              <div class="sp-change">
                <s class="sp-original">{s.original}</s>
                {s.replacements.length > 0 ? (
                  <>
                    <span class="sp-arrow" aria-hidden="true">→</span>
                    {s.replacements.map((r, i) => (
                      <button key={i} type="button" class={`sp-repl${r === "" ? " is-remove" : ""}`} onClick={() => onAccept(i)} aria-label={r === "" ? `Remove “${s.original}”` : `Replace with “${r}”`}>
                        {replacementLabel(r)}
                      </button>
                    ))}
                  </>
                ) : <span class="sp-nofix q-faint">No automatic fix — edit this part yourself.</span>}
              </div>
              <div class="sp-actions">
                {isFixable(s) && <button type="button" class="q-btn q-btn-primary sp-accept" onClick={() => onAccept(0)}>Accept</button>}
                <button type="button" class="q-btn sp-dismiss" onClick={onDismiss}>Dismiss</button>
                <button type="button" class="q-btn q-btn-ghost sp-never" data-testid="never-show" onClick={onNeverShow}>Never show this again</button>
                {isSingleWord(s) && <button type="button" class="q-btn q-btn-ghost sp-addword" onClick={onAddWord}>Add to dictionary</button>}
                <button type="button" class="q-btn q-btn-ghost sp-learn" aria-expanded={explainOpen} onClick={onLearnMore}>Learn more</button>
              </div>
              {explainOpen && (
                <div class="sp-explain q-fade-in" aria-live="polite">
                  {!explain ? (
                    <div class="sp-skel-lines" aria-label="Loading explanation"><span /><span /><span class="short" /></div>
                  ) : explain.status === "loading" && !explain.text ? (
                    <div class="sp-skel-lines" aria-label="Loading explanation"><span /><span /><span class="short" /></div>
                  ) : explain.status === "ok" || explain.status === "loading" ? (
                    <>
                      {explain.why && <p class="sp-explain-why"><strong>Why:</strong> {explain.why}</p>}
                      <p>{explain.text}</p>
                      {explain.status === "ok" && explain.example && <p class="sp-explain-example"><strong>Example:</strong> {explain.example}</p>}
                    </>
                  ) : <p class="sp-explain-error">Couldn’t load an explanation: {explain.error}</p>}
                </div>
              )}
              {s.source === "ai" && <p class="sp-source q-faint">Suggested by AI</p>}
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
