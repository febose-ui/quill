import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { StatsWeeklyResponse } from "../shared/contract";
import { engine } from "../shared/client";
import { getSettings, onSettingsChanged, type Settings } from "../shared/settings";
import type { PanelConnection, PanelSnapshot } from "./connection";

export function useConnection(conn: PanelConnection): PanelSnapshot {
  const [snap, setSnap] = useState<PanelSnapshot>(conn.getSnapshot());
  useEffect(() => {
    const off = conn.subscribe(setSnap);
    setSnap(conn.getSnapshot());
    conn.start();
    return () => { off(); conn.stop(); };
  }, [conn]);
  return snap;
}

export function useSettings(): Settings | null {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    let alive = true;
    void getSettings().then((v) => { if (alive) setS(v); });
    const off = onSettingsChanged((v) => setS(v));
    return () => { alive = false; off(); };
  }, []);
  return s;
}

export type Health = "unknown" | "ok" | "offline" | "error";

/** Engine reachability. Re-checks every `pollMs` while offline so the panel recovers by itself. */
export function useEngineHealth(engineUrl: string | undefined, pollMs = 10_000): { health: Health; error: string | null; check: () => Promise<Health> } {
  const [health, setHealth] = useState<Health>("unknown");
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const check = useCallback(async (): Promise<Health> => {
    const n = ++seq.current;
    const r = await engine({ kind: "health" });
    const h: Health = r.ok ? "ok" : r.offline ? "offline" : "error";
    if (n === seq.current) { setHealth(h); setError(r.ok ? null : r.error); }
    return h;
  }, []);
  useEffect(() => { if (engineUrl !== undefined) void check(); }, [engineUrl, check]);
  useEffect(() => {
    if (health !== "offline") return;
    const t = setInterval(() => void check(), pollMs);
    return () => clearInterval(t);
  }, [health, check, pollMs]);
  return { health, error, check };
}

export type Weekly =
  | { status: "loading" }
  | { status: "ok"; data: StatsWeeklyResponse }
  | { status: "error"; error: string; offline: boolean };

/** Weekly stats, fetched on open, every `intervalMs`, and when the panel becomes visible again. */
export function useWeekly(intervalMs = 60_000): { weekly: Weekly; refresh: () => void } {
  const [weekly, setWeekly] = useState<Weekly>({ status: "loading" });
  const refresh = useCallback(() => {
    void engine({ kind: "statsWeekly" }).then((r) => {
      setWeekly((prev) => (r.ok ? { status: "ok", data: r.data } : prev.status === "ok" && !r.offline ? prev : { status: "error", error: r.error, offline: !!r.offline }));
    });
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, intervalMs);
    const vis = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [refresh, intervalMs]);
  return { weekly, refresh };
}

export function prefersReducedMotion(): boolean {
  try { return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false; } catch { return false; }
}

/** Eased count-up towards `target` (jumps straight there with reduced motion). */
export function useAnimatedNumber(target: number, durationMs = 700): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target || prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      from.current = target;
      setValue(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (target - start) * eased;
      from.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return value;
}

/**
 * Keeps the keyboard's place. Accepting, "Fix all" and every re-check remove or
 * replace cards; when the focused one goes, focus moves to the card now in its
 * place, or to the tab when none are left, instead of the top of the page.
 */
export function useKeepFocus() {
  useEffect(() => {
    let last: { el: Element; index: number } | null = null;
    const heads = () => [...document.querySelectorAll<HTMLElement>(".sp-item:not(.is-leaving) .sp-card-head")];
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as Element;
      const head = el.closest(".sp-card")?.querySelector<HTMLElement>(".sp-card-head");
      last = { el, index: head ? Math.max(0, heads().indexOf(head)) : 0 };
    };
    // A click elsewhere is a decision to leave; a click on a control sets `last` again.
    const onPointerDown = () => { last = null; };
    const restore = () => {
      if (!last || last.el.isConnected || !document.hasFocus()) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      const cards = heads();
      const target = cards[Math.min(last.index, cards.length - 1)] ?? document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      last = null;
      target?.focus();
    };
    const observer = new MutationObserver(restore);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, []);
}
