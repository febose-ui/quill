import { scoreColor } from "../../shared/categories";
import { useAnimatedNumber } from "../hooks";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg class="sp-logo" width={size} height={size} viewBox="0 0 128 128" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sp-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#2fbf86" />
          <stop offset="1" stop-color="#127a55" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="120" height="120" rx="34" fill="url(#sp-logo-g)" />
      <path d="M93 25c-24 3-44 20-52 45l-6 21 7 2 6-14c5 2 11 2 17-1 12-6 20-19 24-33-5 4-10 6-15 6 9-6 16-15 19-26z" fill="#fff" />
      <path d="M30 101h44" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".9" />
    </svg>
  );
}

const R = 22;
const C = 2 * Math.PI * R;

export const SCORE_TOOLTIP =
  "Your overall score (0–100) sums up the open suggestions for this text, weighted by how serious they are and by its length. Accept or dismiss suggestions to raise it.";

export function ScoreRing({ score, busy }: { score: number | null; busy: boolean }) {
  const shown = useAnimatedNumber(score ?? 0);
  const color = scoreColor(score === null ? null : Math.round(shown));
  const frac = score === null ? 0 : Math.max(0, Math.min(100, shown)) / 100;
  const label = score === null ? "Overall score not available yet" : `Overall score ${score} out of 100`;
  return (
    <div class="sp-score-wrap">
      <button type="button" class={`sp-score${busy ? " is-busy" : ""}`} aria-label={label} aria-describedby="sp-score-tip" data-testid="score">
        <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
          <circle class="sp-score-track" cx="26" cy="26" r={R} />
          <circle
            class="sp-score-arc" cx="26" cy="26" r={R}
            style={{ stroke: color, strokeDasharray: `${C}`, strokeDashoffset: `${C * (1 - frac)}` }}
          />
        </svg>
        <span class="sp-score-num" style={{ color: score === null ? undefined : color }}>{score === null ? "—" : Math.round(shown)}</span>
      </button>
      <span class="sp-score-label">Overall score</span>
      <div class="sp-tip" role="tooltip" id="sp-score-tip">{SCORE_TOOLTIP}</div>
    </div>
  );
}

export function Header({ host, score, busy }: { host: string; score: number | null; busy: boolean }) {
  return (
    <header class="sp-header">
      <div class="sp-brand">
        <Logo />
        <div class="sp-brand-text">
          <span class="sp-name">Quill</span>
          <span class="sp-host" title={host || undefined} data-testid="host">{host || "No page"}</span>
        </div>
      </div>
      <ScoreRing score={score} busy={busy} />
    </header>
  );
}
