import { useEffect, useState } from "preact/hooks";
import type { Goals } from "../shared/contract";
import type { Settings } from "../shared/settings";
import { GOAL_OPTIONS } from "./goals";
import type { HealthState } from "./hooks";
import { useCommands, useEngineHealth, useSettings } from "./hooks";
import type { SiteInfo } from "./site";
import { resolveSite, siteEnabledIn, withSite } from "./site";
import { ChipGroup, EngineHelp, IconGear, IconPanel, IconRetry, IconWarn, Kbd, Logo, Switch } from "./ui";

export function EngineCard({ state, onRetry, engineUrl }: { state: HealthState; onRetry(): void; engineUrl?: string }) {
  if (state.status === "checking") {
    return (
      <section class="p-engine is-checking q-card" data-testid="engine-status" data-state="checking" aria-busy="true">
        <div class="p-engine-row">
          <span class="p-spinner" aria-hidden="true" />
          <span class="p-engine-title">Checking engine…</span>
        </div>
        <div class="p-pills" aria-hidden="true"><span class="p-pill is-ghost" /><span class="p-pill is-ghost" /></div>
      </section>
    );
  }
  if (state.status === "ok") {
    const h = state.health;
    return (
      <section class="p-engine is-ok q-card q-fade-in" data-testid="engine-status" data-state="ok">
        <div class="p-engine-row">
          <span class="p-dot is-ok" aria-hidden="true" />
          <span class="p-engine-title">Engine running · <span data-testid="engine-version">v{h.version}</span></span>
        </div>
        <div class="p-pills">
          <span class={"p-pill" + (h.ai ? " is-on" : "")} data-testid="pill-ai">AI {h.ai ? "on" : "off"}</span>
          <span class={"p-pill" + (h.rules ? " is-on" : "")} data-testid="pill-rules">Rules {h.rules ? "on" : "off"}</span>
        </div>
      </section>
    );
  }
  return (
    <section class="p-engine is-down q-card q-fade-in" data-testid="engine-status" data-state="down" role="alert">
      <div class="p-engine-row">
        <span class="p-down-icon" aria-hidden="true"><IconWarn size={16} /></span>
        <span class="p-engine-title">Quill engine isn't running</span>
      </div>
      <p class="p-engine-sub q-muted">
        {state.offline
          ? <>Suggestions come from the local engine{engineUrl ? <> at <code>{engineUrl}</code></> : null}. Start it:</>
          : <>The engine answered with an error: {state.error}</>}
      </p>
      <EngineHelp compact />
      <button type="button" class="q-btn p-retry" onClick={onRetry} data-testid="engine-retry">
        <IconRetry size={14} /> Retry
      </button>
    </section>
  );
}

function SiteRow({ site, settings, onToggle }: { site: SiteInfo | null; settings: Settings; onToggle(v: boolean): void }) {
  if (!site) {
    return (
      <div class="p-row" data-testid="site-row" data-state="loading">
        <div class="p-row-text"><span class="p-row-title">Check writing on this site</span></div>
        <Switch checked={false} disabled onChange={() => {}} label="Check writing on this site" />
      </div>
    );
  }
  if (site.kind === "unsupported") {
    return (
      <div class="p-row is-disabled" data-testid="site-row" data-state="unsupported">
        <div class="p-row-text">
          <span class="p-row-title">Check writing on this page</span>
          <span class="p-row-sub" data-testid="site-unsupported">{site.reason}</span>
        </div>
        <Switch checked={false} disabled onChange={() => {}} label="Check writing on this page" />
      </div>
    );
  }
  const on = siteEnabledIn(settings, site.host);
  const label = `Check writing on ${site.host}`;
  return (
    <div class={"p-row" + (settings.enabled ? "" : " is-muted")} data-testid="site-row" data-state={on ? "on" : "off"}>
      <div class="p-row-text">
        <span class="p-row-title">Check writing on <b class="p-host" title={site.host}>{site.host}</b></span>
        {!settings.enabled
          ? <span class="p-row-sub">Quill is switched off everywhere.</span>
          : !on ? <span class="p-row-sub">Off for this site.</span> : null}
      </div>
      <Switch checked={on} onChange={onToggle} label={label} testId="site-switch" />
    </div>
  );
}

export function Popup({ search = location.search }: { search?: string }) {
  const { settings, mutate } = useSettings();
  const { state, retry } = useEngineHealth(settings?.engineUrl ?? null);
  const commands = useCommands();
  const [site, setSite] = useState<SiteInfo | null>(null);
  const [panelError, setPanelError] = useState("");

  useEffect(() => { void resolveSite(search).then(setSite); }, [search]);

  if (!settings) return <div class="p-root is-loading" aria-busy="true" />;

  const setGoal = <K extends keyof Goals>(k: K, v: Goals[K]) => void mutate((cur) => ({ goals: { ...cur.goals, [k]: v } }));
  const sidebarKey = commands?.find((c) => c.name === "open-sidebar")?.shortcut ?? "";

  const openSidebar = () => {
    setPanelError("");
    // Must run synchronously inside the click (user gesture) — no awaits before open().
    const windowId = site?.windowId;
    const opening = windowId !== undefined
      ? chrome.sidePanel.open({ windowId })
      : chrome.windows.getCurrent().then((w) => chrome.sidePanel.open({ windowId: w.id! }));
    opening.then(() => window.close(), (e: unknown) => setPanelError(String((e as Error)?.message ?? e)));
  };

  return (
    <div class="p-root">
      <header class="p-header">
        <Logo size={26} />
        <h1>Quill</h1>
        <button type="button" class="p-icon-btn" onClick={() => void chrome.runtime.openOptionsPage()} aria-label="Settings" title="Settings">
          <IconGear size={17} />
        </button>
      </header>

      <main class="p-main">
      <EngineCard state={state} onRetry={retry} engineUrl={settings.engineUrl} />

      <section class="p-group q-card">
        <div class="p-row">
          <div class="p-row-text">
            <span class="p-row-title">Quill enabled</span>
            <span class="p-row-sub">{settings.enabled ? "Checking writing as you type." : "Paused on every site."}</span>
          </div>
          <Switch checked={settings.enabled} onChange={(v) => void mutate(() => ({ enabled: v }))} label="Quill enabled" testId="enabled-switch" />
        </div>
        <div class="p-sep" />
        <SiteRow site={site} settings={settings}
          onToggle={(v) => site?.kind === "site" && void mutate((cur) => ({ disabledSites: withSite(cur.disabledSites, site.host, v) }))} />
      </section>

      <section class="p-goals" aria-label="Writing goals">
        <div class="p-goal">
          <span class="p-label">Formality</span>
          <ChipGroup name="formality" label="Formality" value={settings.goals.formality} options={GOAL_OPTIONS.formality}
            onChange={(v) => setGoal("formality", v)} />
        </div>
        <div class="p-goal">
          <span class="p-label">Domain</span>
          <ChipGroup name="domain" label="Domain" value={settings.goals.domain} options={GOAL_OPTIONS.domain}
            onChange={(v) => setGoal("domain", v)} />
        </div>
      </section>

      <button type="button" class="q-btn q-btn-primary p-open" onClick={openSidebar} data-testid="open-sidebar">
        <IconPanel size={16} /> Open sidebar
      </button>
      {panelError && <p class="p-error" role="alert">Couldn't open the sidebar: {panelError}</p>}
      </main>

      <footer class="p-footer">
        <span class="p-shortcut" data-testid="shortcut-hint">
          Sidebar {commands === null ? <span class="q-faint">…</span> : <Kbd shortcut={sidebarKey} />}
        </span>
        <a href="#" onClick={(e) => { e.preventDefault(); void chrome.runtime.openOptionsPage(); }} data-testid="settings-link">Settings</a>
      </footer>
    </div>
  );
}
