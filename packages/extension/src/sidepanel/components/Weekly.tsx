import { CATEGORIES } from "../../shared/contract";
import { CATEGORY_META } from "../../shared/categories";
import type { Weekly as WeeklyState } from "../hooks";
import { formatNumber } from "../format";

export function Weekly({ weekly, onRefresh }: { weekly: WeeklyState; onRefresh: () => void }) {
  return (
    <section class="sp-section" aria-labelledby="sp-week-h" data-testid="weekly">
      <div class="sp-section-row">
        <h2 class="sp-section-title" id="sp-week-h">This week</h2>
        <button type="button" class="sp-link-btn" onClick={onRefresh} aria-label="Refresh weekly stats">Refresh</button>
      </div>
      <p class="q-faint sp-section-blurb">Your last seven days of checking with Quill.</p>
      {weekly.status === "loading" ? (
        <div class="sp-tiles" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} class="sp-tile sp-shimmer" />)}</div>
      ) : weekly.status === "error" ? (
        <div class="sp-orig-error" role="alert">
          <p>{weekly.offline ? "Weekly stats appear when the Quill engine is running." : `Weekly stats unavailable: ${weekly.error}`}</p>
          <button type="button" class="q-btn q-btn-ghost" onClick={onRefresh}>Try again</button>
        </div>
      ) : (
        <WeeklyBody data={weekly.data} />
      )}
    </section>
  );
}

function WeeklyBody({ data }: { data: Extract<WeeklyState, { status: "ok" }>["data"] }) {
  const max = Math.max(1, ...CATEGORIES.map((c) => data.byCategory[c] ?? 0));
  const total = CATEGORIES.reduce((a, c) => a + (data.byCategory[c] ?? 0), 0);
  return (
    <>
      <div class="sp-tiles">
        <Tile label="Words checked" value={formatNumber(data.words)} id="words" />
        <Tile label="Accepted" value={formatNumber(data.accepted)} id="accepted" />
        <Tile label="Day streak" value={`${data.streakDays}`} id="streak" suffix={data.streakDays > 0 ? "🔥" : undefined} />
      </div>
      <figure class="sp-bars" aria-label="Accepted suggestions by category this week">
        {CATEGORIES.map((c) => {
          const v = data.byCategory[c] ?? 0;
          return (
            <div key={c} class="sp-bar-row" data-category={c}>
              <span class="sp-bar-label">{CATEGORY_META[c].label}</span>
              <span class="sp-bar-track" aria-hidden="true">
                <span class="sp-bar-fill" style={{ width: `${(v / max) * 100}%`, background: CATEGORY_META[c].color }} />
              </span>
              <span class="sp-bar-value">{formatNumber(v)}</span>
            </div>
          );
        })}
        <figcaption class="q-faint">{total ? "Accepted suggestions by category" : "Accept suggestions to see your progress by category."}</figcaption>
      </figure>
    </>
  );
}

function Tile({ label, value, id, suffix }: { label: string; value: string; id: string; suffix?: string }) {
  return (
    <div class="sp-tile" data-tile={id}>
      <span class="sp-tile-value">{value}{suffix && <span class="sp-tile-suffix" aria-hidden="true"> {suffix}</span>}</span>
      <span class="sp-tile-label">{label}</span>
    </div>
  );
}
