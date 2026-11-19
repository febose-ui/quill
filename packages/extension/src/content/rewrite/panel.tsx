// The rewrite and reply panels (Preact, rendered into Quill's shadow root).
// All page access goes through callbacks supplied by the controller in index.ts.
import { h, type ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Goals, Quality, RewriteMode } from "../../shared/contract";
import type { StreamMessage, StreamStart } from "../../shared/messages";
import { stream as defaultStream, type StreamHandle } from "../../shared/client";
import { ARROW_RIGHT, BACK, CHEVRON, CLOSE, SPARKLE_PEN, STOP, iconAttrs, type IconDef } from "./icons";

export type StreamFn = (start: StreamStart, onMessage: (m: StreamMessage) => void) => StreamHandle;

function Icon({ def }: { def: IconDef }) {
  return h("svg", iconAttrs(def), def.nodes.map(([tag, attrs], i) => h(tag, { ...attrs, key: i })));
}

// ------------------------------------------------------------------ streaming state

export type RunStatus = "waiting" | "streaming" | "done" | "stopped" | "error";
export type Run = {
  status: RunStatus;
  text: string;
  error?: string;
  offline?: boolean;
  /** Milliseconds from starting the stream to the first visible token (set once). */
  firstTokenMs?: number;
  /** Number of delta frames received so far — proof the answer arrives token by token. */
  chunks: number;
};

const OFFLINE_RE = /engine is not running|engine isn't running|failed to fetch|ECONNREFUSED/i;

function useStream(streamFn: StreamFn) {
  const [run, setRun] = useState<Run | null>(null);
  const handle = useRef<StreamHandle | null>(null);
  const gen = useRef(0);
  const startedAt = useRef(0);
  const cancel = () => { gen.current++; handle.current?.cancel(); handle.current = null; };
  const start = useCallback((req: StreamStart) => {
    cancel();
    const g = gen.current;
    startedAt.current = performance.now();
    setRun({ status: "waiting", text: "", chunks: 0 });
    handle.current = streamFn(req, (m) => {
      if (g !== gen.current) return;
      if (m.type === "delta") setRun((r) => ({
        status: "streaming",
        text: (r?.text ?? "") + m.delta,
        chunks: (r?.chunks ?? 0) + 1,
        firstTokenMs: r?.firstTokenMs ?? Math.round(performance.now() - startedAt.current),
      }));
      else if (m.type === "done") { handle.current = null; setRun((r) => ({ status: "done", text: r?.text ?? "", chunks: r?.chunks ?? 0, firstTokenMs: r?.firstTokenMs })); }
      else {
        handle.current = null;
        setRun((r) => ({ status: "error", text: r?.text ?? "", chunks: r?.chunks ?? 0, firstTokenMs: r?.firstTokenMs, error: m.error, offline: !!m.offline || OFFLINE_RE.test(m.error) }));
      }
    });
  }, [streamFn]);
  const stop = () => { cancel(); setRun((r) => (r ? { ...r, status: "stopped" } : r)); };
  const reset = () => { cancel(); setRun(null); };
  useEffect(() => cancel, []);
  return { run, start, stop, reset };
}

// ------------------------------------------------------------------ shared bits

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("button, input, textarea, [tabindex]"))
    .filter((el) => el.tabIndex >= 0 && el.getAttribute("aria-disabled") !== "true" && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);
}

/** Keep Tab / Shift+Tab inside the panel, and keep keystrokes away from page shortcuts. */
function trapKeys(e: KeyboardEvent) {
  const root = e.currentTarget as HTMLElement;
  if (e.key === "Tab") {
    const els = focusables(root);
    if (els.length) {
      const active = (root.getRootNode() as ShadowRoot).activeElement as HTMLElement | null;
      const i = active ? els.indexOf(active) : -1;
      const next = e.shiftKey ? (i <= 0 ? els[els.length - 1] : els[i - 1]) : (i === -1 || i === els.length - 1 ? els[0] : els[i + 1]);
      e.preventDefault();
      next.focus();
    }
  }
  if (e.key !== "Escape") e.stopPropagation();
}
const stopProp = (e: Event) => e.stopPropagation();

function Shell(props: { title: string; label: string; quality: Quality; onQuality(q: Quality): void; onClose(): void; children: ComponentChildren }) {
  return (
    <div class="q-rw-inner" role="dialog" aria-label={props.label} onKeyDown={trapKeys} onKeyUp={stopProp} onKeyPress={stopProp} onInput={stopProp}>
      <div class="q-rw-head">
        <div class="q-rw-title"><Icon def={SPARKLE_PEN} /><span>{props.title}</span></div>
        <QualityPicker value={props.quality} onChange={props.onQuality} />
        <button type="button" class="q-rw-icon-btn" data-action="close" aria-label="Close" title="Close (Esc)" onClick={props.onClose}><Icon def={CLOSE} /></button>
      </div>
      {props.children}
    </div>
  );
}

const QUALITIES: { id: Quality; label: string; hint: string }[] = [
  { id: "fast", label: "Fast", hint: "Quickest answer" },
  { id: "best", label: "Best", hint: "Highest quality writing" },
  { id: "think", label: "Think", hint: "Reasons first, slowest" },
];

function QualityPicker({ value, onChange }: { value: Quality; onChange(q: Quality): void }) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = QUALITIES.findIndex((q) => q.id === value);
    const n = QUALITIES[(i + (e.key === "ArrowRight" ? 1 : QUALITIES.length - 1)) % QUALITIES.length];
    onChange(n.id);
    ((e.currentTarget as HTMLElement).querySelector(`[data-quality="${n.id}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div class="q-rw-quality" role="radiogroup" aria-label="Quality" onKeyDown={onKey}>
      {QUALITIES.map((q) => (
        <button type="button" role="radio" key={q.id} data-quality={q.id} aria-checked={q.id === value ? "true" : "false"}
          tabIndex={q.id === value ? 0 : -1} title={q.hint} onClick={() => onChange(q.id)}>{q.label}</button>
      ))}
    </div>
  );
}

export type Action = { id: string; label: string; primary?: boolean; run(): Promise<string | null | void> | void };

function ResultView(props: {
  source: ComponentChildren; run: Run; onStop(): void; onRetry(): void; onBack(): void; backLabel: string; actions: Action[];
}) {
  const { run } = props;
  const [notice, setNotice] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const live = run.status === "waiting" || run.status === "streaming";
  const hasText = !!run.text.trim();

  useLayoutEffect(() => {
    const p = previewRef.current;
    if (p && live) p.scrollTop = p.scrollHeight;
  }, [run.text, live]);
  useEffect(() => {
    if (live) stopRef.current?.focus();
    else if (run.status === "done" || (run.status === "stopped" && hasText)) firstAction.current?.focus();
  }, [live, run.status]);
  useEffect(() => setNotice(null), [run]);

  const doAction = async (a: Action) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await a.run();
      if (typeof r === "string") setNotice({ id: a.id, ok: false, text: r });
      else if (a.id === "copy") setNotice({ id: a.id, ok: true, text: "Copied" });
    } finally { setBusy(false); }
  };

  return (
    <div class="q-rw-result" data-status={run.status} data-chunks={run.chunks}>
      <div class="q-rw-source">{props.source}</div>
      <div class="q-rw-preview" ref={previewRef} aria-live="polite" aria-busy={live ? "true" : "false"}>
        {run.status === "waiting" && !run.text ? (
          <div class="q-rw-shimmer" aria-label="Writing"><i /><i /><i /></div>
        ) : (
          <>
            <span class="q-rw-out">{run.text}</span>
            {live && <span class="q-rw-caret" />}
          </>
        )}
      </div>
      {run.status === "error" ? (
        <div class="q-rw-error" role="alert">
          {run.offline ? (
            <>
              <strong>Quill engine isn't running</strong>
              <p>Start the local Quill engine, then open the Quill popup from the toolbar to check the connection.</p>
            </>
          ) : (
            <>
              <strong>Something went wrong</strong>
              <p>{run.error}</p>
            </>
          )}
        </div>
      ) : notice && !notice.ok ? (
        <div class="q-rw-error" role="alert"><strong>Couldn't apply it</strong><p>{notice.text}</p></div>
      ) : (
        <div class="q-rw-status">
          {live && <><span class="q-rw-dot" /> {run.status === "waiting" ? "Thinking…" : (
            <span class="q-rw-live" data-first-token-ms={run.firstTokenMs ?? ""} data-chunks={run.chunks}>
              Streaming live{run.firstTokenMs !== undefined && ` · first token ${(run.firstTokenMs / 1000).toFixed(1)}s`} · {run.chunks} {run.chunks === 1 ? "token" : "tokens"}
            </span>
          )}</>}
          {run.status === "stopped" && "Stopped."}
          {run.status === "done" && run.firstTokenMs !== undefined && (
            <span class="q-rw-live q-rw-live-done" data-first-token-ms={run.firstTokenMs} data-chunks={run.chunks}>
              Streamed in {run.chunks} {run.chunks === 1 ? "token" : "tokens"} · first at {(run.firstTokenMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      )}
      <div class="q-rw-actions">
        {live ? (
          <button type="button" class="q-rw-act" data-action="stop" ref={stopRef} onClick={props.onStop}><Icon def={STOP} />Stop</button>
        ) : (
          <>
            {hasText && run.status !== "error" && props.actions.map((a, i) => (
              <button type="button" class="q-rw-act" key={a.id} data-action={a.id} data-primary={a.primary ? "" : undefined}
                data-done={notice?.ok && notice.id === a.id ? "" : undefined} aria-disabled={busy ? "true" : undefined}
                ref={i === 0 ? firstAction : undefined} onClick={() => void doAction(a)}>
                {notice?.ok && notice.id === a.id ? notice.text : a.label}
              </button>
            ))}
            <button type="button" class="q-rw-act" data-action="retry" ref={!hasText || run.status === "error" ? firstAction : undefined} onClick={props.onRetry}>Retry</button>
          </>
        )}
        <span class="q-rw-spacer" />
        <button type="button" class="q-rw-act q-rw-ghost" data-action="back" onClick={props.onBack}><Icon def={BACK} />{props.backLabel}</button>
      </div>
    </div>
  );
}

function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return ref;
}

// ------------------------------------------------------------------ rewrite panel

export const MODES: { id: Exclude<RewriteMode, "custom">; label: string }[] = [
  { id: "improve", label: "Improve" },
  { id: "shorten", label: "Shorten" },
  { id: "expand", label: "Expand" },
  { id: "summarize", label: "Summarize" },
  { id: "humanize", label: "Sound human" },
  { id: "academic", label: "Academic" },
  { id: "formal", label: "More formal" },
  { id: "casual", label: "More casual" },
  { id: "confident", label: "Confident" },
  { id: "friendly", label: "Friendly" },
  { id: "simplify", label: "Simplify" },
];

export type RewritePanelProps = {
  selected: string;
  singleLine: boolean;
  quality: Quality;
  goals: Goals;
  onQuality(q: Quality): void;
  replace(result: string): Promise<string | null>;
  insert(result: string): Promise<string | null>;
  copy(result: string): Promise<boolean>;
  close(): void;
  stream?: StreamFn;
  /** Start a mode immediately (full-text "Improve it"). */
  autoMode?: RewriteMode;
  /** The writing-voice instruction (voice + accepted-rewrite samples). */
  styleInstruction?: string;
  /** Label for the style chip ("Human voice", "Academic voice", "Sound like me"). */
  styleLabel?: string;
};

export function RewritePanel(p: RewritePanelProps) {
  const [quality, setQuality] = useState<Quality>(p.quality);
  const [instruction, setInstruction] = useState("");
  const [req, setReq] = useState<{ mode: RewriteMode; instruction?: string } | null>(null);
  const [hint, setHint] = useState(false);
  const { run, start, stop, reset } = useStream(p.stream ?? defaultStream);
  const firstChip = useFocusOnMount<HTMLButtonElement>();
  const modesRef = useRef<HTMLDivElement>(null);

  const go = (mode: RewriteMode, instr?: string) => {
    setReq({ mode, instruction: instr });
    // The writing voice rides along on every rewrite; a custom instruction is
    // combined with it (never duplicated, never replaced, never "undefined").
    const voice = p.styleInstruction;
    const instruction = !instr
      ? voice
      : !voice || instr === voice
        ? instr
        : `${instr}\n${voice}`;
    start({ kind: "rewrite", body: { text: p.selected, mode, ...(instruction ? { instruction } : {}), goals: p.goals, quality } });
  };
  const pickQuality = (q: Quality) => { setQuality(q); p.onQuality(q); };
  const submitCustom = () => {
    const i = instruction.trim();
    if (!i) { setHint(true); return; }
    go("custom", i);
  };
  const back = () => {
    reset();
    setReq(null);
    requestAnimationFrame(() => (modesRef.current?.querySelector<HTMLElement>(`[data-mode="${req?.mode ?? "improve"}"]`) ?? firstChip.current)?.focus());
  };

  // Full-text "Improve it": open straight into a running improve rewrite.
  useEffect(() => {
    if (p.autoMode) go(p.autoMode);
    // Only on mount: a mode change from the user must not re-trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = req ? (req.mode === "custom" ? `“${req.instruction}”` : MODES.find((m) => m.id === req.mode)?.label ?? req.mode) : "";
  return (
    <Shell title="Rewrite with AI" label="Rewrite with AI" quality={quality} onQuality={pickQuality} onClose={p.close}>
      {!req || !run ? (
        <div class="q-rw-modes" ref={modesRef}>
          <div class="q-rw-chips" role="group" aria-label="Rewrite modes">
            {MODES.map((m, i) => (
              <button type="button" class="q-rw-chip" key={m.id} data-mode={m.id} ref={i === 0 ? firstChip : undefined} onClick={() => go(m.id)}>{m.label}</button>
            ))}
            {p.styleInstruction && (
              <button type="button" class="q-rw-chip q-rw-chip-style" data-mode="sound-like-me"
                title={p.styleInstruction.slice(0, 240)}
                onClick={() => go("custom", p.styleInstruction)}>{p.styleLabel ?? "Sound like me"}</button>
            )}
          </div>
          <div class="q-rw-field">
            <input type="text" class="q-rw-instruction" placeholder="Or tell Quill what to do…" aria-label="Custom instruction" value={instruction}
              maxLength={500}
              onInput={(e) => { setInstruction((e.currentTarget as HTMLInputElement).value); setHint(false); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); submitCustom(); } }} />
            <button type="button" class="q-rw-icon-btn" data-action="custom" aria-label="Rewrite with this instruction"
              aria-disabled={instruction.trim() ? undefined : "true"} onClick={submitCustom}><Icon def={ARROW_RIGHT} /></button>
          </div>
          {hint && <div class="q-rw-hint">Type an instruction first, e.g. “make it sound excited”.</div>}
        </div>
      ) : (
        <ResultView
          source={<><b>{label}</b> · {p.selected.length > 70 ? p.selected.slice(0, 70).trimEnd() + "…" : p.selected}</>}
          run={run}
          onStop={stop}
          onRetry={() => go(req.mode, req.instruction)}
          onBack={back}
          backLabel="Modes"
          actions={[
            { id: "replace", label: "Replace", primary: true, run: () => p.replace(run.text) },
            { id: "insert", label: p.singleLine ? "Insert after" : "Insert below", run: () => p.insert(run.text) },
            { id: "copy", label: "Copy", run: async () => ((await p.copy(run.text)) ? null : "The clipboard isn't available on this page.") },
          ]}
        />
      )}
    </Shell>
  );
}

// ------------------------------------------------------------------ reply panel

export const REPLY_CHIPS = ["Say yes", "Decline politely", "Ask for details", "Thank them", "Follow up"] as const;

export type ReplyPanelProps = {
  title: string;
  mode: "reply" | "compose";
  context: string;
  sourceLabel: string;
  quality: Quality;
  goals: Goals;
  /** The writing-voice instruction, so drafted replies match the chosen voice. */
  styleInstruction?: string;
  onQuality(q: Quality): void;
  insert(result: string): Promise<string | null>;
  copy(result: string): Promise<boolean>;
  close(): void;
  stream?: StreamFn;
};

export function ReplyPanel(p: ReplyPanelProps) {
  const [quality, setQuality] = useState<Quality>(p.quality);
  const [intent, setIntent] = useState("");
  const [context, setContext] = useState(p.context);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const { run, start, stop, reset } = useStream(p.stream ?? defaultStream);
  const intentRef = useFocusOnMount<HTMLInputElement>();

  const go = (i: string) => {
    const want = i.trim();
    if (!want) { setHint(true); intentRef.current?.focus(); return; }
    setSent(want);
    start({ kind: "reply", body: { context: context.trim(), intent: want, ...(p.styleInstruction ? { instruction: p.styleInstruction } : {}), goals: p.goals, quality } });
  };
  const pickQuality = (q: Quality) => { setQuality(q); p.onQuality(q); };
  const back = () => { reset(); setSent(null); requestAnimationFrame(() => intentRef.current?.focus()); };

  const summary = context.trim() ? context.trim().replace(/\s+/g, " ").slice(0, 90) : "No context found. Add some if it helps.";
  return (
    <Shell title={p.title} label={p.title} quality={quality} onQuality={pickQuality} onClose={p.close}>
      {sent === null || !run ? (
        <div class="q-rw-form">
          <div class="q-rw-field" style={{ marginTop: 0 }}>
            <input type="text" ref={intentRef} class="q-rw-intent" aria-label="What do you want to say?" value={intent} maxLength={1000}
              placeholder={p.mode === "reply" ? "What do you want to say?" : "What should Quill write?"}
              onInput={(e) => { setIntent((e.currentTarget as HTMLInputElement).value); setHint(false); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(intent); } }} />
          </div>
          {hint && <div class="q-rw-hint">Tell Quill what you want to say, or pick a quick option.</div>}
          {p.mode === "reply" && (
            <div class="q-rw-chips" role="group" aria-label="Quick replies" style={{ marginTop: "10px" }}>
              {REPLY_CHIPS.map((c) => (
                <button type="button" class="q-rw-chip" key={c} data-intent={c} onClick={() => { setIntent(c); go(c); }}>{c}</button>
              ))}
            </div>
          )}
          <button type="button" class="q-rw-context-toggle" aria-expanded={open ? "true" : "false"} data-action="toggle-context" onClick={() => setOpen(!open)}>
            <Icon def={CHEVRON} />
            <span class="q-rw-context-summary"><b>{p.sourceLabel}</b> · {summary}</span>
            <span class="q-rw-count">{context.length.toLocaleString()}</span>
          </button>
          {open && (
            <textarea class="q-rw-context" aria-label="Context" value={context} rows={6}
              placeholder="Paste the message you're answering, or anything Quill should know."
              onInput={(e) => setContext((e.currentTarget as HTMLTextAreaElement).value)} />
          )}
          <button type="button" class="q-rw-act q-rw-generate" data-primary="" data-action="generate" onClick={() => go(intent)}>
            <Icon def={SPARKLE_PEN} />Generate
          </button>
        </div>
      ) : (
        <ResultView
          source={<><b>{p.mode === "reply" ? "Reply" : "Draft"}</b> · {sent}</>}
          run={run}
          onStop={stop}
          onRetry={() => go(sent)}
          onBack={back}
          backLabel="Edit"
          actions={[
            { id: "insert", label: "Insert", primary: true, run: () => p.insert(run.text) },
            { id: "copy", label: "Copy", run: async () => ((await p.copy(run.text)) ? null : "The clipboard isn't available on this page.") },
          ]}
        />
      )}
    </Shell>
  );
}
