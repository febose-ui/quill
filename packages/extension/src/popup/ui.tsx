// Small UI building blocks shared by the popup and the options page.
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  ENGINE_AUTOSTART_COMMAND, ENGINE_FIRST_RUN_COMMAND, ENGINE_HELP_FOOTNOTE, ENGINE_START_COMMAND, ENGINE_START_STEPS,
} from "../shared/engineHelp";
import { copyText, shortcutKeys } from "./hooks";

// ------------------------------------------------------------------ icons (inline, currentColor)
type IconProps = { size?: number; class?: string };
const svg = (d: ComponentChildren, { size = 16, class: cls }: IconProps, vb = "0 0 24 24") => (
  <svg class={cls} width={size} height={size} viewBox={vb} fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>
);
export const IconCopy = (p: IconProps) => svg(<><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>, p);
export const IconCheck = (p: IconProps) => svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, p);
export const IconRetry = (p: IconProps) => svg(<><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>, p);
export const IconGear = (p: IconProps) => svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>, p);
export const IconPanel = (p: IconProps) => svg(<><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4v16" /></>, p);
export const IconWarn = (p: IconProps) => svg(<><path d="M12 3.5 2.5 20h19L12 3.5z" /><path d="M12 10v4.5M12 17.2v.1" /></>, p);
export const IconX = (p: IconProps) => svg(<path d="M6 6l12 12M18 6 6 18" />, p);
export const IconSearch = (p: IconProps) => svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>, p);
export const IconPlus = (p: IconProps) => svg(<path d="M12 5v14M5 12h14" />, p);
export const IconExternal = (p: IconProps) => svg(<><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>, p);

export function Logo({ size = 28 }: { size?: number }) {
  return <img class="q-logo" src="icons/icon.svg" width={size} height={size} alt="" draggable={false} />;
}

// ------------------------------------------------------------------ controls
export function Switch(props: {
  checked: boolean; onChange(v: boolean): void; label: string; disabled?: boolean; id?: string; testId?: string;
}) {
  return (
    <button type="button" role="switch" class="q-switch" id={props.id} aria-checked={props.checked} aria-label={props.label}
      disabled={props.disabled} data-testid={props.testId} onClick={() => props.onChange(!props.checked)} />
  );
}

export function ChipGroup<T extends string>(props: {
  label: string; value: T; options: { value: T; label: string; hint?: string }[]; onChange(v: T): void; name?: string;
}) {
  return (
    <div class="q-chips" role="group" aria-label={props.label} data-group={props.name}>
      {props.options.map((o) => (
        <button key={o.value} type="button" class="q-chip" aria-pressed={o.value === props.value} title={o.hint}
          data-value={o.value} onClick={() => o.value !== props.value && props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>(props: {
  label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void; name?: string;
}) {
  const idx = Math.max(0, props.options.findIndex((o) => o.value === props.value));
  const n = props.options.length;
  return (
    <div class="q-seg" role="radiogroup" aria-label={props.label} data-group={props.name}
      style={{ "--seg-n": n, "--seg-i": idx } as JSX.CSSProperties}>
      <span class="q-seg-thumb" aria-hidden="true" />
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} data-value={o.value}
          class="q-seg-opt" onClick={() => o.value !== props.value && props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ shortcut }: { shortcut: string }) {
  const keys = shortcutKeys(shortcut);
  if (!keys.length) return <span class="q-faint">not set</span>;
  return <span class="q-kbds">{keys.map((k, i) => <kbd key={i}>{k}</kbd>)}</span>;
}

/** A command line with a copy button. */
export function CommandLine({ command, label }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    if (await copyText(command)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <div class="q-cmd">
      <code>{command}</code>
      <button type="button" class={"q-cmd-copy" + (copied ? " is-copied" : "")} onClick={copy}
        aria-label={copied ? "Copied" : label ?? "Copy command"} title={copied ? "Copied" : "Copy command"}>
        {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}

/** How to start the engine. `compact` (popup) folds the first-run and login-item commands. */
export function EngineHelp({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div class="q-help" data-testid="engine-help">
        <ol class="q-steps">
          <li><span>Open Terminal.</span></li>
          <li>
            <span>Run this and keep the window open:</span>
            <CommandLine command={ENGINE_START_COMMAND} label="Copy start command" />
          </li>
          <li><span>Press <b>Retry</b>.</span></li>
        </ol>
        <details class="q-more">
          <summary>First time on this Mac?</summary>
          <p class="q-muted">Set it up and start it in one go:</p>
          <CommandLine command={ENGINE_FIRST_RUN_COMMAND} label="Copy setup command" />
          <p class="q-muted">Start it automatically at login:</p>
          <CommandLine command={ENGINE_AUTOSTART_COMMAND} label="Copy login-item command" />
        </details>
        <p class="q-footnote q-faint">{ENGINE_HELP_FOOTNOTE}</p>
      </div>
    );
  }
  return (
    <div class="q-help" data-testid="engine-help">
      <ol class="q-steps">
        {ENGINE_START_STEPS.map((s, i) => (
          <li key={i}>
            <span>{s.text}</span>
            {s.command && <CommandLine command={s.command} />}
          </li>
        ))}
      </ol>
      <p class="q-footnote q-faint">{ENGINE_HELP_FOOTNOTE}</p>
    </div>
  );
}
