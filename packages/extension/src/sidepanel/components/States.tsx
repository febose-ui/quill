import { useState } from "preact/hooks";
import { ENGINE_HELP } from "../engineHelp";
import { RefreshIcon } from "./icons";

export const NO_FIELD_TEXT = "Click into any text box and start writing — Quill will check as you type.";
export const CLEAN_TEXT = "Looking sharp — no issues found.";
export const OFFLINE_WHY = "Quill’s engine runs locally on this Mac, so your writing never leaves it.";

function Illustration({ kind }: { kind: "write" | "clean" | "off" | "plug" | "error" | "lock" }) {
  const paths: Record<typeof kind, preact.JSX.Element> = {
    write: <><rect x="10" y="14" width="44" height="34" rx="6" /><path d="M18 26h22M18 34h14" /><path d="M44 40l8-8 4 4-8 8h-4z" /></>,
    clean: <><circle cx="32" cy="32" r="20" /><path d="M23 33l6 6 12-14" /></>,
    off: <><circle cx="32" cy="32" r="20" /><path d="M18 46L46 18" /></>,
    plug: <><path d="M24 14v10M40 14v10" /><path d="M18 24h28v8a14 14 0 0 1-28 0z" /><path d="M32 46v6" /></>,
    error: <><path d="M32 12l22 38H10z" /><path d="M32 26v11M32 43v1" /></>,
    lock: <><rect x="16" y="28" width="32" height="22" rx="5" /><path d="M23 28v-6a9 9 0 0 1 18 0v6" /></>,
  };
  return (
    <svg class={`sp-illo sp-illo-${kind}`} viewBox="0 0 64 64" width="56" height="56" aria-hidden="true"
      fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      {paths[kind]}
    </svg>
  );
}

export function EmptyCard({ kind, title, children, testId }: { kind: Parameters<typeof Illustration>[0]["kind"]; title: string; children?: preact.ComponentChildren; testId: string }) {
  return (
    <div class={`sp-empty q-fade-in sp-empty-${kind}`} data-testid={testId} role="status">
      <Illustration kind={kind} />
      <h2 class="sp-empty-title">{title}</h2>
      {children}
    </div>
  );
}

export function NoField() {
  return <EmptyCard kind="write" title="Ready when you are" testId="state-nofield"><p class="q-muted">{NO_FIELD_TEXT}</p></EmptyCard>;
}

export function Restricted() {
  return (
    <EmptyCard kind="lock" title="Quill can’t run on this page" testId="state-restricted">
      <p class="q-muted">Browser pages and the extension store don’t allow extensions. Switch to a regular website to get suggestions.</p>
    </EmptyCard>
  );
}

export function Clean({ onRecheck, score }: { onRecheck: () => void; score?: number | null }) {
  return (
    <EmptyCard kind="clean" title={CLEAN_TEXT} testId="state-clean">
      <p class="q-muted">
        {score !== null && score !== undefined
          ? `No changes suggested. Your writing scored ${score}/100 — keep going.`
          : "Keep writing — Quill checks as you type."}
      </p>
      <button type="button" class="q-btn q-btn-ghost" onClick={onRecheck}><RefreshIcon /> Check again</button>
    </EmptyCard>
  );
}

export function Disabled({ host, globalOff, onEnable }: { host: string; globalOff: boolean; onEnable: () => void }) {
  return (
    <EmptyCard kind="off" title={globalOff ? "Quill is turned off" : `Quill is off for ${host}`} testId="state-disabled">
      <p class="q-muted">
        {globalOff
          ? "Suggestions are paused on every site. Turn Quill back on to check your writing again."
          : "You switched Quill off on this site, so it isn’t reading or checking anything here."}
      </p>
      <button type="button" class="q-btn q-btn-primary" onClick={onEnable} data-testid="enable-site">
        {globalOff ? "Turn Quill on" : `Turn on for ${host}`}
      </button>
    </EmptyCard>
  );
}

export function Offline({ engineUrl, onRetry, retrying }: { engineUrl: string; onRetry: () => void; retrying: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (cmd: string) => {
    try { await navigator.clipboard.writeText(cmd); setCopied(cmd); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div class="sp-offline q-fade-in" data-testid="state-offline" role="alert">
      <div class="sp-offline-head">
        <Illustration kind="plug" />
        <div>
          <h2 class="sp-empty-title">Quill engine isn’t running</h2>
          <p class="q-muted">{ENGINE_HELP.summary}</p>
          <p class="q-faint sp-offline-why">{OFFLINE_WHY}</p>
        </div>
      </div>
      <ol class="sp-steps">
        <li>
          <span>In Terminal, run (and keep the window open):</span>
          <CommandLine cmd={ENGINE_HELP.command} copied={copied === ENGINE_HELP.command} onCopy={copy} />
        </li>
        <li>
          <span>First time on this Mac? This sets it up and starts it:</span>
          <CommandLine cmd={ENGINE_HELP.setupCommand} copied={copied === ENGINE_HELP.setupCommand} onCopy={copy} />
        </li>
        <li><span>Press Retry. Full instructions: <code>{ENGINE_HELP.readme}</code></span></li>
      </ol>
      <p class="q-faint sp-offline-url">Quill looks for it at <code>{engineUrl}</code></p>
      <button type="button" class="q-btn q-btn-primary" onClick={onRetry} disabled={retrying} data-testid="retry">
        <RefreshIcon spinning={retrying} /> {retrying ? "Checking…" : "Retry"}
      </button>
    </div>
  );
}

function CommandLine({ cmd, copied, onCopy }: { cmd: string; copied: boolean; onCopy: (c: string) => void }) {
  return (
    <div class="sp-cmd">
      <code>{cmd}</code>
      <button type="button" class="sp-cmd-copy" onClick={() => onCopy(cmd)} aria-label={`Copy command: ${cmd}`}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

export function ErrorCard({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div class="sp-error q-fade-in" data-testid="state-error" role="alert">
      <Illustration kind="error" />
      <div>
        <h2 class="sp-error-title">Something went wrong</h2>
        <p class="q-muted">{error}</p>
        <button type="button" class="q-btn" onClick={onRetry}><RefreshIcon /> Retry</button>
      </div>
    </div>
  );
}

export function Skeleton() {
  return (
    <div class="sp-skeleton" data-testid="state-checking" aria-busy="true" aria-label="Checking your text">
      <div class="sp-skel-pills">{[0, 1, 2, 3].map((i) => <span key={i} class="sp-shimmer" />)}</div>
      {[0, 1, 2].map((i) => (
        <div key={i} class="sp-skel-card">
          <span class="sp-shimmer sp-skel-dot" />
          <span class="sp-skel-col"><span class="sp-shimmer" /><span class="sp-shimmer short" /></span>
        </div>
      ))}
    </div>
  );
}

export function GdocsBanner({ source, onRefresh, busy }: { source?: string; onRefresh: () => void; busy: boolean }) {
  return (
    <div class="sp-banner" data-testid="gdocs-banner" role="note">
      <div class="sp-banner-text">
        <strong>Google Docs mode</strong> — suggestions appear here; Accept selects the text in your document and replaces it.
        {source && <span class="sp-banner-source q-faint">Text source: {source}</span>}
      </div>
      <button type="button" class="q-btn sp-banner-btn" onClick={onRefresh} disabled={busy}><RefreshIcon spinning={busy} /> Refresh</button>
    </div>
  );
}
