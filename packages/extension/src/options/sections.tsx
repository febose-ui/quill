import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Goals, HealthResponse, Language, Quality } from "../shared/contract";
import { DEFAULT_ENGINE_URL } from "../shared/contract";
import type { Settings, Theme } from "../shared/settings";
import { applyTheme } from "../shared/theme";
import { engine } from "../shared/client";
import { GOAL_OPTIONS, GOAL_ORDER, GOAL_TITLES } from "../popup/goals";
import { settingsFlushed, useCommands } from "../popup/hooks";
import { ChipGroup, EngineHelp, IconCheck, IconExternal, IconPlus, IconWarn, IconX, Kbd, Logo, Segmented, Switch } from "../popup/ui";
import { normalizeHost, validateEngineUrl } from "./validate";

type Mutate = (fn: (cur: Settings) => Partial<Settings>) => Promise<Settings>;
type Props = { settings: Settings; mutate: Mutate };

export function Section(props: { id: string; title: string; blurb?: string; children: ComponentChildren }) {
  return (
    <section class="o-section" id={props.id} aria-labelledby={`${props.id}-h`} data-section={props.id}>
      <header class="o-section-head">
        <h2 id={`${props.id}-h`}>{props.title}</h2>
        {props.blurb && <p class="q-muted">{props.blurb}</p>}
      </header>
      {props.children}
    </section>
  );
}

function Row(props: { title: string; sub?: ComponentChildren; children: ComponentChildren; stack?: boolean; htmlFor?: string }) {
  return (
    <div class={"o-row" + (props.stack ? " is-stack" : "")}>
      <div class="o-row-text">
        {props.htmlFor ? <label class="o-row-title" for={props.htmlFor}>{props.title}</label> : <span class="o-row-title">{props.title}</span>}
        {props.sub && <span class="o-row-sub">{props.sub}</span>}
      </div>
      <div class="o-row-ctl">{props.children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ General
const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" },
];
const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en-US", label: "American English" }, { value: "en-GB", label: "British English" }, { value: "auto", label: "Auto-detect" },
];
export const QUALITIES: { value: Quality; label: string; hint: string }[] = [
  { value: "fast", label: "Fast", hint: "Quickest answers. Good for everyday rewrites." },
  { value: "best", label: "Best", hint: "Highest quality wording. Takes a little longer." },
  { value: "think", label: "Think", hint: "Deeper reasoning for tricky text. Slower." },
];

export function General({ settings, mutate }: Props) {
  return (
    <Section id="general" title="General" blurb="How Quill looks and behaves everywhere.">
      <div class="q-card o-card">
        <Row title="Quill enabled" sub="Turn off to pause checking on every site.">
          <Switch checked={settings.enabled} label="Quill enabled" testId="opt-enabled" onChange={(v) => void mutate(() => ({ enabled: v }))} />
        </Row>
        <Row title="Theme" sub="Applies to the popup, sidebar, settings and in-page cards.">
          <Segmented name="theme" label="Theme" value={settings.theme} options={THEMES}
            onChange={(v) => { applyTheme(document.documentElement, v); void mutate(() => ({ theme: v })); }} />
        </Row>
        <Row title="Language" sub="Spelling and grammar variant to check against.">
          <Segmented name="language" label="Language" value={settings.language} options={LANGUAGES}
            onChange={(v) => void mutate(() => ({ language: v }))} />
        </Row>
        <Row title="Default AI quality" sub="Used for rewrites and replies." stack>
          <div class="o-quality" role="radiogroup" aria-label="Default AI quality" data-group="quality">
            {QUALITIES.map((q) => (
              <button key={q.value} type="button" role="radio" aria-checked={settings.quality === q.value} data-value={q.value}
                class="o-quality-opt" onClick={() => settings.quality !== q.value && void mutate(() => ({ quality: q.value }))}>
                <span class="o-quality-head"><span class="o-radio" aria-hidden="true" />{q.label}</span>
                <span class="o-quality-hint">{q.hint}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row title="Show issue badge" sub="The small counter in the corner of the field you're typing in.">
          <Switch checked={settings.showBadge} label="Show issue badge" testId="opt-badge" onChange={(v) => void mutate(() => ({ showBadge: v }))} />
        </Row>
        <Row title="Show rewrite button" sub="Appears when you select text in a field.">
          <Switch checked={settings.showRewrite} label="Show rewrite button" testId="opt-rewrite" onChange={(v) => void mutate(() => ({ showRewrite: v }))} />
        </Row>
        <Row title="Auto-correct common typos" sub="As you type: fixes unambiguous misspellings (teh → the), capitalizes sentence starts and collapses double spaces. One Undo reverts each fix.">
          <Switch checked={settings.autoCorrect !== false} label="Auto-correct common typos" testId="opt-autocorrect" onChange={(v) => void mutate(() => ({ autoCorrect: v }))} />
        </Row>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ Goals
export function WritingGoals({ settings, mutate }: Props) {
  const set = <K extends keyof Goals>(k: K, v: Goals[K]) => void mutate((cur) => ({ goals: { ...cur.goals, [k]: v } }));
  return (
    <Section id="goals" title="Writing goals" blurb="Quill tailors suggestions and rewrites to these goals. You can also change them from the popup.">
      <div class="q-card o-card">
        {GOAL_ORDER.map((k) => (
          <Row key={k} title={GOAL_TITLES[k].title} sub={GOAL_TITLES[k].blurb} stack>
            <ChipGroup name={k} label={GOAL_TITLES[k].title} value={settings.goals[k]}
              options={GOAL_OPTIONS[k] as { value: Goals[typeof k]; label: string; hint: string }[]}
              onChange={(v) => set(k, v)} />
          </Row>
        ))}
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ Sites
export function Sites({ settings, mutate }: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    const r = normalizeHost(draft);
    if (!r.ok) { setError(r.error); return; }
    if (settings.disabledSites.includes(r.value)) { setError(`${r.value} is already switched off.`); return; }
    setError("");
    setDraft("");
    void mutate((cur) => ({ disabledSites: [...cur.disabledSites.filter((h) => h !== r.value), r.value].sort((a, b) => a.localeCompare(b)) }));
  };
  const list = settings.disabledSites;
  const casualHosts = [
    { host: "slack.com", label: "Slack" },
    { host: "x.com", label: "X" },
    { host: "twitter.com", label: "Twitter" },
  ];
  const isCasual = (host: string) =>
    settings.siteProfiles?.[host]?.formality === "informal";
  const toggleCasual = (host: string) =>
    void mutate((cur) => ({
      siteProfiles: {
        ...(cur.siteProfiles ?? {}),
        [host]: isCasual(host) ? {} : { formality: "informal" as const, domain: "casual" as const },
      },
    }));
  return (
    <Section id="sites" title="Sites" blurb="Quill checks your writing on every site except these.">
      <div class="q-card o-card o-pad">
        <div class="o-inline-form">
          <input class={"q-input" + (error ? " is-invalid" : "")} type="text" value={draft} placeholder="example.com" aria-label="Site to switch off"
            aria-invalid={!!error} data-testid="site-input" spellcheck={false} autocomplete="off"
            onInput={(e) => { setDraft((e.currentTarget as HTMLInputElement).value); if (error) setError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <button type="button" class="q-btn q-btn-primary" onClick={add} disabled={!draft.trim()} data-testid="site-add">
            <IconPlus size={14} /> Switch off
          </button>
        </div>
        <p class={"o-field-note is-error" + (error ? " is-shown" : "")} role="alert" data-testid="site-error">{error}</p>
        {list.length === 0 ? (
          <p class="o-empty">Quill is on for every site. Switch a site off here or from the toolbar popup while you're on it.</p>
        ) : (
          <ul class="o-list" data-testid="site-list">
            {list.map((h) => (
              <li key={h} class="o-list-item q-fade-in" data-host={h}>
                <span class="o-monogram" aria-hidden="true">{h.replace(/^www\./, "").charAt(0).toUpperCase()}</span>
                <span class="o-host">{h}</span>
                <button type="button" class="q-btn q-btn-ghost o-remove" aria-label={`Turn Quill back on for ${h}`}
                  onClick={() => void mutate((cur) => ({ disabledSites: cur.disabledSites.filter((x) => x !== h) }))}>
                  <IconX size={13} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div class="q-card o-card o-pad" style={{ marginTop: "12px" }}>
        <h3 class="o-subhead">Casual tone on chat &amp; social</h3>
        <p class="q-muted">Quill is more lenient about slang and informal style on these sites.</p>
        {casualHosts.map(({ host, label }) => (
          <Row key={host} title={label} sub={host}>
            <Switch
              checked={isCasual(host)}
              label={`Casual tone on ${label}`}
              testId={`casual-${host}`}
              onChange={() => toggleCasual(host)}
            />
          </Row>
        ))}
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ Shortcuts
function isBrave(): boolean {
  return !!(navigator as Navigator & { brave?: unknown }).brave;
}

export function Shortcuts() {
  const cmds = useCommands();
  const brave = isBrave();
  const page = brave ? "brave://extensions/shortcuts" : "chrome://extensions/shortcuts";
  return (
    <Section id="shortcuts" title="Keyboard shortcuts" blurb="Shortcuts are managed by your browser.">
      <div class="q-card o-card">
        {cmds === null ? <div class="o-row"><span class="q-faint">Loading…</span></div>
          : cmds.length === 0 ? <div class="o-row"><span class="q-muted">No shortcuts are defined.</span></div>
          : cmds.map((c) => (
            <div class="o-row" key={c.name} data-command={c.name}>
              <div class="o-row-text"><span class="o-row-title">{c.description}</span></div>
              <div class="o-row-ctl"><Kbd shortcut={c.shortcut} /></div>
            </div>
          ))}
      </div>
      <div class="o-after">
        <button type="button" class="q-btn" data-testid="open-shortcuts" onClick={() => void chrome.tabs.create({ url: page })}>
          <IconExternal size={14} /> Change shortcuts
        </button>
        <span class="q-muted o-after-note">
          Opens <code>{page}</code>.{brave ? "" : <> In Brave, use <code>brave://extensions/shortcuts</code>.</>}
        </span>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ Engine
type TestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "ok"; health: HealthResponse }
  | { status: "fail"; error: string; offline: boolean };

export function EngineSection({ settings, mutate }: Props) {
  const [draft, setDraft] = useState(settings.engineUrl);
  const [error, setError] = useState("");
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const [focused, setFocused] = useState(false);

  // Follow external changes unless the user is mid-edit.
  useEffect(() => { if (!focused) setDraft(settings.engineUrl); }, [settings.engineUrl, focused]);

  /** Validate + save the draft. Returns false when invalid. */
  const commit = async (value = draft): Promise<boolean> => {
    const r = validateEngineUrl(value);
    if (!r.ok) { setError(r.error); return false; }
    setError("");
    setDraft(r.value);
    if (r.value !== settings.engineUrl) {
      setTest({ status: "idle" });
      await mutate(() => ({ engineUrl: r.value }));
    }
    return true;
  };

  const runTest = async () => {
    if (!(await commit())) return;
    // The service worker reads the URL from storage: make sure a save started on blur has landed.
    await settingsFlushed();
    setTest({ status: "testing" });
    const t0 = Date.now();
    const res = await engine({ kind: "health" });
    const wait = 350 - (Date.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (res.ok) setTest({ status: "ok", health: res.data });
    else setTest({ status: "fail", error: res.error, offline: !!res.offline });
  };

  return (
    <Section id="engine" title="Engine" blurb="Quill's suggestions come from the Quill engine running on this computer.">
      <div class="q-card o-card o-pad">
        <label class="o-label" for="engine-url">Engine address</label>
        <div class="o-inline-form">
          <input id="engine-url" class={"q-input o-mono" + (error ? " is-invalid" : "")} type="url" value={draft} spellcheck={false}
            autocomplete="off" aria-invalid={!!error} data-testid="engine-url"
            onFocus={() => setFocused(true)}
            onBlur={() => { setFocused(false); void commit(); }}
            onInput={(e) => { setDraft((e.currentTarget as HTMLInputElement).value); if (error) setError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void commit(); } }} />
          <button type="button" class="q-btn q-btn-primary" onClick={() => void runTest()} disabled={test.status === "testing"} data-testid="engine-test">
            {test.status === "testing" ? <><span class="o-spinner" aria-hidden="true" /> Testing…</> : "Test connection"}
          </button>
        </div>
        <p class={"o-field-note is-error" + (error ? " is-shown" : "")} role="alert" data-testid="engine-url-error">{error}</p>
        <div class="o-engine-foot">
          {settings.engineUrl !== DEFAULT_ENGINE_URL && (
            <button type="button" class="o-link" data-testid="engine-reset"
              onClick={() => { setDraft(DEFAULT_ENGINE_URL); setError(""); setTest({ status: "idle" }); void mutate(() => ({ engineUrl: DEFAULT_ENGINE_URL })); }}>
              Reset to {DEFAULT_ENGINE_URL}
            </button>
          )}
        </div>
        <div class="o-test" data-testid="engine-test-result" data-state={test.status}>
          {test.status === "ok" && (
            <div class="o-test-box is-ok q-fade-in">
              <IconCheck size={16} />
              <span>Connected · <b data-testid="engine-test-version">v{test.health.version}</b></span>
              <span class={"o-pill" + (test.health.ai ? " is-on" : "")}>AI {test.health.ai ? "on" : "off"}</span>
              <span class={"o-pill" + (test.health.rules ? " is-on" : "")}>Rules {test.health.rules ? "on" : "off"}</span>
            </div>
          )}
          {test.status === "fail" && (
            <div class="o-test-box is-fail q-fade-in">
              <IconWarn size={16} />
              <span>{test.offline ? `Couldn't reach the engine at ${settings.engineUrl}.` : `The engine answered with an error: ${test.error}`}</span>
            </div>
          )}
        </div>
      </div>
      <div class="q-card o-card o-pad o-help-card">
        <h3>How to start the engine</h3>
        <EngineHelp />
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ About
export function About() {
  const m = chrome.runtime.getManifest();
  return (
    <Section id="about" title="About">
      <div class="q-card o-card o-pad o-about">
        <Logo size={44} />
        <div>
          <div class="o-about-name">{m.name} <span class="q-muted" data-testid="about-version">v{m.version}</span></div>
          <p class="q-muted">{m.description}</p>
        </div>
      </div>
    </Section>
  );
}
