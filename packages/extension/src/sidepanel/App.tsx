import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { PanelCommand } from "../shared/messages";
import { hostOf, isSiteEnabled, updateSettings } from "../shared/settings";
import { DEFAULT_ENGINE_URL } from "../shared/contract";
import type { CommandOutcome, PanelConnection } from "./connection";
import { useConnection, useEngineHealth, useSettings, useWeekly, useKeepFocus } from "./hooks";
import { Header } from "./components/Header";
import { Suggestions } from "./components/Suggestions";
import { AiWritingCard, CategoryScores, GoalsEditor, OriginalityCard, TextStats, TonePanel } from "./components/Insights";
import { CitationsCard } from "./components/Citations";
import { SnippetsCard } from "./components/Snippets";
import { Weekly } from "./components/Weekly";
import { Clean, Disabled, ErrorCard, GdocsBanner, NoField, Offline, Restricted, Skeleton } from "./components/States";

export type AppProps = { connection: PanelConnection; weeklyIntervalMs?: number; healthPollMs?: number };
type Tab = "suggestions" | "insights";

/** Pages where content scripts can't run (chrome://, the Web Store, other extensions...). */
export function isRestrictedUrl(url: string): boolean {
  if (!url) return false;
  if (!/^(https?|file):/i.test(url)) return true;
  return /^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)\//i.test(url);
}

const QUIET_FAILURES: PanelCommand["kind"][] = ["focus"];

export function App({ connection, weeklyIntervalMs, healthPollMs }: AppProps) {
  const snap = useConnection(connection);
  const settings = useSettings();
  const { health, check: checkHealth } = useEngineHealth(settings?.engineUrl, healthPollMs);
  const { weekly, refresh: refreshWeekly } = useWeekly(weeklyIntervalMs);
  const [tab, setTab] = useState<Tab>("suggestions");
  const [toast, setToast] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>();
  const onNotice = useCallback((text: string | null) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    if (text) noticeTimer.current = setTimeout(() => setNotice(null), 8000);
  }, []);

  const state = snap.state;
  const host = state?.host || hostOf(snap.tabUrl);
  const send = useCallback((command: PanelCommand) => connection.send(command), [connection]);
  const onResult = useCallback((cb: (r: CommandOutcome) => void) => connection.onCommandResult(cb), [connection]);

  useEffect(() => connection.onCommandResult((r) => {
    if (r.ok || (r.kind && QUIET_FAILURES.includes(r.kind))) return;
    setToast(r.error ?? "That didn’t work. Try again.");
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }), [connection]);
  useEffect(() => () => { clearTimeout(toastTimer.current); clearTimeout(noticeTimer.current); }, []);

  // The engine came back (a check succeeded): refresh what depends on it.
  useKeepFocus();
  const status = state?.status;
  useEffect(() => {
    if (status === "ok" && health !== "ok") void checkHealth();
    if (status === "ok" && weekly.status === "error") refreshWeekly();
  }, [status]);

  const globalOff = settings ? !settings.enabled : false;
  const siteOff = !!host && !!settings && !isSiteEnabled(settings, host);
  const disabled = status === "disabled" || siteOff || globalOff;
  const offline = !disabled && (status === "offline" || (health === "offline" && status !== "ok" && status !== "checking"));
  const busy = status === "checking";

  const retry = async () => {
    setRetrying(true);
    const h = await checkHealth();
    setRetrying(false);
    if (h === "ok") { send({ kind: "recheck" }); refreshWeekly(); }
  };
  const undoAll = (batchId: string) => {
    if (send({ kind: "undoFixAll", batchId })) onNotice(null);
  };
  const enableSite = async () => {
    await updateSettings((s) => ({ enabled: true, disabledSites: s.disabledSites.filter((h) => h !== host) }));
  };

  const nSuggestions = state?.suggestions.length ?? 0;

  let main: preact.ComponentChildren;
  if (disabled) main = <Disabled host={host || "this site"} globalOff={globalOff && !siteOff} onEnable={() => void enableSite()} />;
  else if (offline) main = <Offline engineUrl={settings?.engineUrl ?? DEFAULT_ENGINE_URL} onRetry={() => void retry()} retrying={retrying} />;
  else if (!state) main = !snap.received && snap.tabId !== null ? <Skeleton /> : isRestrictedUrl(snap.tabUrl) ? <Restricted /> : <NoField />;
  else {
    const hasText = state.text.trim().length > 0;
    const pendingFirst = (status === "checking" || status === "idle") && hasText && state.score === null && nSuggestions === 0;
    main = (
      <>
        {status === "error" && <ErrorCard error={state.error ?? "The check failed."} onRetry={() => send({ kind: "recheck" })} />}
        <CategoryScores scores={state.categoryScores} />
        {!hasText && nSuggestions === 0 ? (status === "error" ? null : <NoField />)
          : pendingFirst ? <Skeleton />
          : nSuggestions === 0 && status !== "error" ? <Clean score={state.score} onRecheck={() => send({ kind: "recheck" })} />
          : nSuggestions > 0 ? <Suggestions key={state.fieldId} state={state} send={send} onResult={onResult} busy={busy} onNotice={onNotice} />
          : null}
      </>
    );
  }

  return (
    <div class="sp-app">
      <Header host={host} score={disabled || offline ? null : state?.score ?? null} busy={busy} />
      {state?.mode === "gdocs" && !disabled && <GdocsBanner source={state.source} onRefresh={() => send({ kind: "recheck" })} busy={busy} />}
      <nav aria-label="Quill side panel">
      <div class="sp-tabs" role="tablist" aria-label="Quill side panel">
        <button type="button" role="tab" id="sp-tab-s" aria-controls="sp-panel-s" aria-selected={tab === "suggestions"} tabIndex={tab === "suggestions" ? 0 : -1}
          class="sp-tab" onClick={() => setTab("suggestions")} onKeyDown={(e) => { if (e.key === "ArrowRight") { setTab("insights"); document.getElementById("sp-tab-i")?.focus(); } }}>
          Suggestions{nSuggestions > 0 && !disabled && !offline && <span class="sp-tab-count">{nSuggestions}</span>}
        </button>
        <button type="button" role="tab" id="sp-tab-i" aria-controls="sp-panel-i" aria-selected={tab === "insights"} tabIndex={tab === "insights" ? 0 : -1}
          class="sp-tab" onClick={() => setTab("insights")} onKeyDown={(e) => { if (e.key === "ArrowLeft") { setTab("suggestions"); document.getElementById("sp-tab-s")?.focus(); } }}>
          Insights
        </button>
        <span class="sp-tab-ink" data-tab={tab} aria-hidden="true" />
      </div>
      </nav>
      <main class="sp-main">
        <div role="tabpanel" id="sp-panel-s" aria-labelledby="sp-tab-s" hidden={tab !== "suggestions"} class="sp-panel">
          {notice && !disabled && !offline && <p class="sp-hint q-fade-in" role="status">{notice}</p>}
          {state?.undoBatch && !disabled && !offline && (
            <div class="sp-undo q-fade-in" data-testid="undo-all-bar">
              <span role="status">Fixed {state.undoBatch.count} {state.undoBatch.count === 1 ? "issue" : "issues"}</span>
              <button type="button" class="q-btn sp-undo-all" data-testid="undo-all" onClick={() => undoAll(state.undoBatch!.id)}>Undo all</button>
            </div>
          )}
          {main}
        </div>
        <div role="tabpanel" id="sp-panel-i" aria-labelledby="sp-tab-i" hidden={tab !== "insights"} class="sp-panel">
          <TonePanel tone={state?.tone ?? []} pending={busy} />
          <AiWritingCard ai={state?.aiWriting} text={state?.text ?? ""} send={send} />
          {!disabled && !offline && state && (
            <OriginalityCard text={state.text} title={state.title || state.host} />
          )}
          {!disabled && !offline && <CitationsCard pageTitle={state?.title ?? ""} pageUrl={snap.tabUrl} />}
          <SnippetsCard snippets={settings?.snippets ?? []} hasField={!!state} send={send} />
          <GoalsEditor settings={settings} />
          <TextStats text={state?.text ?? ""} stats={state?.stats ?? null} />
          <Weekly weekly={weekly} onRefresh={refreshWeekly} />
        </div>
      </main>
      <div class={`sp-toast${toast ? " is-on" : ""}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
