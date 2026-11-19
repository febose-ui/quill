import { useEffect, useRef, useState } from "preact/hooks";
import type { AiWritingResult, CheckStats, Goals, OriginalityResponse, Tone } from "../../shared/contract";
import type { PanelCommand } from "../../shared/messages";
import { CATEGORY_META } from "../../shared/categories";
import { CATEGORIES } from "../../shared/contract";
import { engine } from "../../shared/client";
import { getSettings, updateSettings, presetGoals, type Settings, type WritingVoice } from "../../shared/settings";
import { countCharacters, countSentences, countWords, formatNumber, formatReadingTime, readabilityHint, readabilityLabel } from "../format";

// ---------------------------------------------------------------- performance dials

/**
 * Grammarly-style per-category performance: four 0-99 dials (Correctness,
 * Clarity, Engagement, Delivery) straight from the engine's full check.
 */
export function CategoryScores({ scores }: { scores: Record<string, number> | null | undefined }) {
  if (!scores) return null;
  return (
    <section class="sp-section sp-perf" aria-labelledby="sp-perf-h" data-testid="category-scores">
      <h2 class="sp-section-title" id="sp-perf-h">Performance</h2>
      <div class="sp-perf-grid">
        {CATEGORIES.map((c) => {
          const v = Math.round(Math.max(0, Math.min(99, scores[c] ?? 99)));
          const color = v >= 85 ? "#1f9d6b" : v >= 65 ? "#e0a100" : CATEGORY_META[c].color;
          return (
            <div key={c} class="sp-perf-cell" data-category={c}>
              <span class="sp-dot" aria-hidden="true" style={{ "--cat": CATEGORY_META[c].color }} />
              <span class="sp-perf-label">{CATEGORY_META[c].label}</span>
              <span class="sp-meter" role="meter" aria-valuemin={0} aria-valuemax={99} aria-valuenow={v} aria-label={`${CATEGORY_META[c].label} score`}>
                <span class="sp-meter-fill" style={{ width: `${v}%`, background: color }} />
              </span>
              <span class="sp-perf-value" style={{ color }}>{v}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- AI writing check

const AI_SIGNAL: Record<AiWritingResult["label"], { title: string; color: string }> = {
  low: { title: "Looks human-written", color: "#1f9d6b" },
  medium: { title: "Inconclusive — mixed signals", color: "#e0a100" },
  high: { title: "Likely AI-written", color: "#e5484d" },
};

type AiCardResult = AiWritingResult & { modelPct?: number; localPct?: number; offline?: boolean };

export function AiWritingCard({ ai, text, send }: { ai: AiWritingResult | null | undefined; text: string; send: (cmd: PanelCommand) => boolean }) {
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState<{ status: "idle" } | { status: "scanning" } | { status: "ok"; data: AiCardResult } | { status: "error"; error: string; offline: boolean }>({ status: "idle" });
  useEffect(() => setScan({ status: "idle" }), [ai?.likelihood, text]);
  if (!ai) return null;

  const pctOf = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  const shown: AiCardResult = scan.status === "ok" ? scan.data : ai;
  const pct = pctOf(shown.likelihood);
  const signal = AI_SIGNAL[shown.label];
  const words = countWords(text);

  const runScan = async () => {
    setScan({ status: "scanning" });
    const r = await engine({ kind: "aiScan", body: { text: text.trim() } });
    if (!r.ok) { setScan({ status: "error", error: r.error, offline: !!r.offline }); return; }
    const d = r.data;
    const shown: AiCardResult = {
      ...d.verdict,
      ...(d.model ? { modelPct: pctOf(d.model.likelihood) } : {}),
      localPct: pctOf(d.local.likelihood),
      ...(d.offline ? { offline: true } : {}),
    };
    setScan({ status: "ok", data: shown });
  };

  return (
    <section class="sp-section" aria-labelledby="sp-aiw-h" data-testid="ai-writing">
      <h2 class="sp-section-title" id="sp-aiw-h">AI writing check</h2>
      <p class="q-faint sp-section-blurb">A calibrated local signal — never proof. A deep scan adds a model judge.</p>
      <div class="sp-aiw" data-label={shown.label}>
        <div class="sp-aiw-row">
          <span class="sp-aiw-pct" style={{ color: signal.color }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="AI likelihood">
            {pct}<span class="q-faint">% AI</span>
          </span>
          <span class="sp-aiw-title" style={{ color: signal.color }}>{signal.title}</span>
        </div>
        <span class="sp-meter sp-meter-lg" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="AI likelihood">
          <span class="sp-meter-fill" style={{ width: `${pct}%`, background: signal.color }} />
        </span>
        <p class="q-faint sp-aiw-summary">{shown.summary}</p>
        {(scan.status === "ok" && (shown.modelPct !== undefined || shown.localPct !== undefined)) && (
          <p class="q-faint sp-aiw-split">
            local signal {shown.localPct ?? pct}%{shown.modelPct !== undefined && <> · model judge {shown.modelPct}%</>}
          </p>
        )}
        {scan.status === "ok" && scan.data.offline && (
          <p class="q-faint sp-aiw-split">Deep scan couldn’t reach the model — showing the local signal only.</p>
        )}
        {shown.evidence.length > 0 && (
          <>
            <button type="button" class="sp-link-btn sp-aiw-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Why this reading"} ({shown.evidence.length})
            </button>
            {open && (
              <ul class="sp-aiw-evidence q-fade-in">
                {shown.evidence.map((e) => (
                  <li key={e.id} data-sid={e.id}>
                    <strong>{e.label}</strong>
                    <span class="q-faint"> — {e.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {shown.sentences && shown.sentences.length > 0 && (
          <div class="sp-aiw-suspects" data-testid="ai-suspects">
            <span class="sp-aiw-suspects-h">Most suspect sentences</span>
            {shown.sentences.slice(0, 3).map((s) => (
              <blockquote key={s.start} data-note={s.note}>
                “{s.text.length > 160 ? s.text.slice(0, 160).trimEnd() + "…" : s.text}”
                <span class="q-faint">{s.note}</span>
              </blockquote>
            ))}
          </div>
        )}
        {scan.status === "scanning" && words >= 30 && (
          <div class="sp-skel-lines" aria-busy="true" role="status"><span /><span className="short" /></div>
        )}
        {scan.status !== "scanning" && words >= 30 && (
          <div class="sp-aiw-actions">
            <button type="button" class="q-btn q-btn-ghost sp-aiw-deep" data-testid="ai-deep-scan" onClick={() => void runScan()}>
              {scan.status === "ok" ? "Deep scan again" : "Deep scan with AI"}
            </button>
            {shown.label !== "low" && (
              <button type="button" class="q-btn q-btn-primary sp-aiw-humanize" data-testid="ai-humanize"
                title="Rewrite the whole field so it reads like a person wrote it"
                onClick={() => send({ kind: "improveAll", mode: "humanize" })}>
                Make it read human
              </button>
            )}
          </div>
        )}
        {scan.status === "error" && (
          <div class="sp-orig-error" role="alert">
            <p>{scan.offline ? "Start the Quill engine for a deep scan — the local reading above still stands." : `Deep scan failed: ${scan.error}`}</p>
            <button type="button" class="q-btn q-btn-ghost" onClick={() => void runScan()}>Try again</button>
          </div>
        )}
        <p class="sp-aiw-disclaimer q-faint">{shown.disclaimer}</p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- originality

type OriginalityState =
  | { status: "idle" }
  | { status: "scanning" }
  | { status: "ok"; data: OriginalityResponse }
  | { status: "error"; error: string; offline: boolean };

export function OriginalityCard({ text, title }: { text: string; title: string }) {
  const [state, setState] = useState<OriginalityState>({ status: "idle" });
  const [expanded, setExpanded] = useState<number | null>(null);
  const words = countWords(text);

  const scan = async () => {
    setState({ status: "scanning" });
    const t = text.trim();
    if (!t) { setState({ status: "error", error: "There is no text to scan yet.", offline: false }); return; }
    const r = await engine({ kind: "originality", body: { text: t, title: title.trim() || "Untitled document" } });
    setState(r.ok ? { status: "ok", data: r.data } : { status: "error", error: r.error, offline: !!r.offline });
  };

  return (
    <section class="sp-section" aria-labelledby="sp-orig-h" data-testid="originality">
      <h2 class="sp-section-title" id="sp-orig-h">Originality</h2>
      <p class="q-faint sp-section-blurb">
        Checks this text ({formatNumber(words)} words) against every document you’ve scanned before — the local, private version of a plagiarism check.
      </p>
      {state.status === "idle" && (
        <button type="button" class="q-btn q-btn-primary" data-testid="originality-scan" disabled={words === 0} onClick={() => void scan()}>
          Scan for reuse
        </button>
      )}
      {state.status === "scanning" && (
        <div class="sp-skel-lines" aria-busy="true" role="status"><span /><span /><span className="short" /></div>
      )}
      {state.status === "error" && (
        <div class="sp-orig-error" role="alert">
          <p>{state.offline ? "Start the Quill engine to scan — the scan runs entirely on this Mac." : `Couldn’t scan: ${state.error}`}</p>
          <button type="button" class="q-btn" onClick={() => void scan()}>Try again</button>
        </div>
      )}
      {state.status === "ok" && (
        <div class="sp-orig-result q-fade-in" data-testid="originality-result">
          <p class={state.data.matches.length === 0 ? "sp-orig-clean" : "sp-orig-flag"} role="status">{state.data.summary}</p>
          {state.data.matches.map((m, i) => (
            <div key={m.docId} class="sp-orig-match">
              <button type="button" class="sp-orig-match-head" aria-expanded={expanded === i} onClick={() => setExpanded(expanded === i ? null : i)}>
                <span class="sp-orig-match-title">{m.title}</span>
                <span class="sp-orig-match-pct" style={{ color: m.overlap >= 0.25 ? "#e5484d" : "#e0a100" }}>
                  {Math.round(m.overlap * 100)}% of this text
                </span>
              </button>
              <p class="q-faint">
                {m.matchedWords} shared word{m.matchedWords === 1 ? "" : "s"} across {m.passages.length} passage{m.passages.length === 1 ? "" : "s"}
              </p>
              {expanded === i && (
                <ul class="sp-orig-passages q-fade-in">
                  {m.passages.slice(0, 4).map((p, j) => (
                    <li key={j}><blockquote>“{p.text.length > 220 ? p.text.slice(0, 220).trimEnd() + "…" : p.text}”</blockquote></li>
                  ))}
                  {m.passages.length > 4 && <li class="q-faint">…and {m.passages.length - 4} more passage{m.passages.length - 4 === 1 ? "" : "s"}</li>}
                </ul>
              )}
            </div>
          ))}
          <p class="q-faint sp-orig-note">This scan added the text to your local originality index, on this Mac only. Nothing is sent anywhere.</p>
          <button type="button" class="q-btn q-btn-ghost" data-testid="originality-scan" onClick={() => void scan()}>Scan again</button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- tone
export function TonePanel({ tone, pending }: { tone: Tone[]; pending: boolean }) {
  const top = [...tone].sort((a, b) => b.confidence - a.confidence).slice(0, 3);
  return (
    <section class="sp-section" aria-labelledby="sp-tone-h" data-testid="tone">
      <h2 class="sp-section-title" id="sp-tone-h">Tone</h2>
      <p class="q-faint sp-section-blurb">How the text comes across — the strongest detected tones.</p>
      {top.length === 0 ? (
        <p class="q-faint sp-empty-line">{pending ? "Detecting tone…" : "Tone shows up once Quill has read a few sentences."}</p>
      ) : (
        <ul class="sp-tones">
          {top.map((t, i) => {
            const pct = Math.round(Math.max(0, Math.min(1, t.confidence)) * 100);
            return (
              <li key={t.label} class={`sp-tone${i === 0 ? " is-main" : ""}`}>
                <span class="sp-tone-emoji" aria-hidden="true">{t.emoji}</span>
                <span class="sp-tone-label">{t.label}</span>
                <span class="sp-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${t.label} confidence`}>
                  <span class="sp-meter-fill" style={{ width: `${pct}%` }} />
                </span>
                <span class="sp-tone-pct">{pct}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- goals
type GoalKey = keyof Goals;
type Opt<K extends GoalKey> = { value: Goals[K]; label: string; help: string };

export const GOALS: { [K in GoalKey]: { title: string; options: Opt<K>[] } } = {
  audience: {
    title: "Audience",
    options: [
      { value: "general", label: "General", help: "Easy for anyone to follow; jargon gets flagged." },
      { value: "knowledgeable", label: "Knowledgeable", help: "Readers know the basics; some terms are fine." },
      { value: "expert", label: "Expert", help: "Specialists; technical depth is welcome." },
    ],
  },
  formality: {
    title: "Formality",
    options: [
      { value: "informal", label: "Informal", help: "Relaxed and conversational; contractions are fine." },
      { value: "neutral", label: "Neutral", help: "Everyday professional; avoids slang." },
      { value: "formal", label: "Formal", help: "Polished and precise; no contractions or slang." },
    ],
  },
  domain: {
    title: "Domain",
    options: [
      { value: "general", label: "General", help: "Standard checks for everyday writing." },
      { value: "academic", label: "Academic", help: "Strict about precision, hedging and citations style." },
      { value: "business", label: "Business", help: "Clear, direct and professional." },
      { value: "email", label: "Email", help: "Friendly, scannable messages with a clear ask." },
      { value: "casual", label: "Casual", help: "Lenient on style; only real errors stand out." },
      { value: "creative", label: "Creative", help: "Room for voice, rhythm and expressive language." },
    ],
  },
  intent: {
    title: "Intent",
    options: [
      { value: "inform", label: "Inform", help: "Explain facts and ideas clearly." },
      { value: "describe", label: "Describe", help: "Paint a picture with concrete detail." },
      { value: "convince", label: "Convince", help: "Persuade with confident, direct wording." },
      { value: "tell-story", label: "Tell a story", help: "Keep the reader moving through events." },
    ],
  },
};
const GOAL_KEYS: GoalKey[] = ["audience", "formality", "domain", "intent"];

const VOICE_OPTIONS: { value: WritingVoice; label: string; help: string }[] = [
  { value: "human", label: "Human", help: "Every rewrite and drafted reply sounds like a real person — plain, direct, varied rhythm, no AI cadence." },
  { value: "academic", label: "Academic", help: "Essay-grade scholarly voice, and the checker turns academic too (expert audience, formal register, academic domain)." },
  { value: "none", label: "Default", help: "No voice instruction — rewrites follow the mode and your goals alone." },
];

export function GoalsEditor({ settings }: { settings: Settings | null }) {
  const [local, setLocal] = useState<Goals | null>(settings?.goals ?? null);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => { if (settings) setLocal(settings.goals); }, [settings?.goals]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const choose = async <K extends GoalKey>(key: K, value: Goals[K]) => {
    if (!local || local[key] === value) return;
    const goals = { ...local, [key]: value };
    setLocal(goals);
    // Merge onto the stored goals so a concurrent edit elsewhere (popup) isn't lost.
    const stored = await getSettings();
    await updateSettings({ goals: { ...stored.goals, [key]: value } });
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1600);
  };

  const chooseVoice = async (voice: WritingVoice) => {
    if (!local || settings?.voice === voice) return;
    // One click: the voice plus the goals it implies (intent is kept as chosen).
    const snap = presetGoals(voice);
    const goals = snap ? { ...local, ...snap } : local;
    setLocal(goals);
    const stored = await getSettings();
    await updateSettings({
      voice,
      ...(snap ? { goals: { ...stored.goals, ...snap } } : {}),
    });
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1600);
  };

  return (
    <section class="sp-section" aria-labelledby="sp-goals-h" data-testid="goals">
      <div class="sp-section-row">
        <h2 class="sp-section-title" id="sp-goals-h">Goals</h2>
        <span class={`sp-saved${saved ? " is-on" : ""}`} role="status" aria-live="polite">{saved ? "Saved · rechecking" : ""}</span>
      </div>
      <p class="q-faint sp-section-blurb">Suggestions adapt to who you’re writing for and why.</p>
      {!local ? (
        <div class="sp-skel-lines"><span /><span /></div>
      ) : (
        <>
          <div class="sp-goal" data-goal="voice">
            <div class="sp-goal-label" id="sp-goal-voice">Writing voice</div>
            <div class="sp-seg" role="radiogroup" aria-labelledby="sp-goal-voice">
              {VOICE_OPTIONS.map((o) => (
                <button
                  key={o.value} type="button" role="radio" aria-checked={(settings?.voice ?? "human") === o.value}
                  tabIndex={(settings?.voice ?? "human") === o.value ? 0 : -1}
                  class="sp-seg-btn" data-value={o.value} onClick={() => void chooseVoice(o.value)}
                >{o.label}</button>
              ))}
            </div>
            <p class="sp-goal-help q-faint">{VOICE_OPTIONS.find((o) => o.value === (settings?.voice ?? "human"))?.help}</p>
          </div>
          {GOAL_KEYS.map((k) => <GoalRow key={k} k={k} value={local[k]} onChoose={(v) => void choose(k, v)} />)}
        </>
      )}
    </section>
  );
}

function GoalRow<K extends GoalKey>({ k, value, onChoose }: { k: K; value: Goals[K]; onChoose: (v: Goals[K]) => void }) {
  const g = GOALS[k];
  const opts = g.options as Opt<K>[];
  const current = opts.find((o) => o.value === value) ?? opts[0];
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const i = opts.findIndex((o) => o.value === value);
    let n = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % opts.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + opts.length) % opts.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = opts.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onChoose(opts[n].value);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[n]?.focus();
  };
  return (
    <div class="sp-goal" data-goal={k}>
      <div class="sp-goal-label" id={`sp-goal-${k}`}>{g.title}</div>
      <div class="sp-seg" role="radiogroup" aria-labelledby={`sp-goal-${k}`} ref={ref} onKeyDown={onKeyDown}>
        {opts.map((o) => (
          <button
            key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1}
            class="sp-seg-btn" data-value={o.value} onClick={() => onChoose(o.value)}
          >{o.label}</button>
        ))}
      </div>
      <p class="sp-goal-help q-faint">{current.help}</p>
    </div>
  );
}

// ---------------------------------------------------------------- text stats
export function TextStats({ text, stats }: { text: string; stats: CheckStats | null }) {
  const words = stats?.words ?? countWords(text);
  const chars = countCharacters(text);
  const sentences = countSentences(text);
  const readSec = stats?.readingTimeSec ?? (words / 238) * 60;
  const readability = stats ? Math.round(stats.readability) : null;
  const avgSentence = stats?.avgSentenceWords ?? (sentences > 0 ? Math.round((words / sentences) * 10) / 10 : null);
  const gradeBand = stats?.gradeBand ?? null;
  return (
    <section class="sp-section" aria-labelledby="sp-stats-h" data-testid="text-stats">
      <h2 class="sp-section-title" id="sp-stats-h">Text stats</h2>
      <p class="q-faint sp-section-blurb">Counts and reading level for the text in the field.</p>
      <dl class="sp-stats">
        <Stat label="Words" value={formatNumber(words)} id="words" />
        <Stat label="Reading time" value={formatReadingTime(readSec)} id="reading" />
        <Stat label="Characters" value={formatNumber(chars)} id="chars" />
        <Stat label="Sentences" value={formatNumber(sentences)} id="sentences" />
        <Stat label="Avg. sentence" value={avgSentence === null ? "—" : `${avgSentence} words`} id="avg-sentence" />
        <Stat label="Reading level" value={gradeBand ?? "—"} id="grade" />
      </dl>
      <div class="sp-readability" data-testid="readability">
        <div class="sp-readability-row">
          <span class="sp-stat-label">Readability</span>
          <span class="sp-readability-score">{readability === null ? "—" : readability}<span class="q-faint">/100</span></span>
        </div>
        <span class="sp-meter sp-meter-lg" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readability ?? undefined} aria-label="Readability">
          <span class="sp-meter-fill" style={{ width: `${Math.max(0, Math.min(100, readability ?? 0))}%` }} />
        </span>
        <p class="sp-readability-label">
          {readability === null ? <span class="q-faint">Available after the full check.</span> : <><strong>{readabilityLabel(readability)}</strong> <span class="q-faint">· {readabilityHint(readability)}{gradeBand ? ` · about ${gradeBand.toLowerCase()} level` : ""}</span></>}
        </p>
      </div>
    </section>
  );
}

function Stat({ label, value, id }: { label: string; value: string; id: string }) {
  return (
    <div class="sp-stat" data-stat={id}>
      <dt class="sp-stat-label">{label}</dt>
      <dd class="sp-stat-value">{value}</dd>
    </div>
  );
}
