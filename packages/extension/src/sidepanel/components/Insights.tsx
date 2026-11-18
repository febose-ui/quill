import { useEffect, useRef, useState } from "preact/hooks";
import type { CheckStats, Goals, Tone } from "../../shared/contract";
import { getSettings, updateSettings, type Settings } from "../../shared/settings";
import { countCharacters, countSentences, countWords, formatNumber, formatReadingTime, readabilityHint, readabilityLabel } from "../format";

// ---------------------------------------------------------------- tone
export function TonePanel({ tone, pending }: { tone: Tone[]; pending: boolean }) {
  const top = [...tone].sort((a, b) => b.confidence - a.confidence).slice(0, 3);
  return (
    <section class="sp-section" aria-labelledby="sp-tone-h">
      <h2 class="sp-section-title" id="sp-tone-h">Tone</h2>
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

  return (
    <section class="sp-section" aria-labelledby="sp-goals-h">
      <div class="sp-section-row">
        <h2 class="sp-section-title" id="sp-goals-h">Goals</h2>
        <span class={`sp-saved${saved ? " is-on" : ""}`} role="status" aria-live="polite">{saved ? "Saved · rechecking" : ""}</span>
      </div>
      <p class="q-faint sp-section-blurb">Suggestions adapt to who you’re writing for and why.</p>
      {!local ? (
        <div class="sp-skel-lines"><span /><span /></div>
      ) : GOAL_KEYS.map((k) => <GoalRow key={k} k={k} value={local[k]} onChoose={(v) => void choose(k, v)} />)}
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
    <section class="sp-section" aria-labelledby="sp-stats-h">
      <h2 class="sp-section-title" id="sp-stats-h">Text stats</h2>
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
