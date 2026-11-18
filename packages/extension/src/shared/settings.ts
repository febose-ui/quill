import type { Goals, Language, Quality } from "./contract";
import { DEFAULT_ENGINE_URL } from "./contract";

export type Theme = "system" | "light" | "dark";

/** A saved canned phrase — the Grammarly "snippets" counterpart: insert it
 * from the side panel, or type `;shortcut` + space in any text field. */
export type Snippet = {
  id: string;
  name: string;
  text: string;
  /** Typed as `;shortcut` (or `:shortcut`) followed by a space to expand. */
  shortcut?: string;
};

export type Settings = {
  /** Master switch. */
  enabled: boolean;
  /** Hostnames where Quill is switched off. */
  disabledSites: string[];
  /** Personal dictionary (case-insensitive match against suggestion.original). */
  dictionary: string[];
  language: Language;
  theme: Theme;
  quality: Quality;
  goals: Goals;
  engineUrl: string;
  /** Show the floating badge in text fields. */
  showBadge: boolean;
  /** Show the rewrite button when text is selected in a field. */
  showRewrite: boolean;
  /** Auto-correct unambiguous common typos as you finish typing them. */
  autoCorrect?: boolean;
  /** Optional additive per-site goal overrides (e.g. casual tone on Slack/X). */
  siteProfiles?: Record<string, Partial<Goals>>;
  /** Short accepted rewrites used by "Sound like me". */
  styleSamples?: string[];
  /** Saved canned phrases: side-panel insert + `;shortcut` expansion. */
  snippets?: Snippet[];
};

export const DEFAULT_GOALS: Goals = {
  audience: "general",
  formality: "neutral",
  domain: "general",
  intent: "inform",
};

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  disabledSites: [],
  dictionary: [],
  language: "en-GB",
  theme: "system",
  quality: "fast",
  goals: DEFAULT_GOALS,
  engineUrl: DEFAULT_ENGINE_URL,
  showBadge: true,
  showRewrite: true,
  autoCorrect: true,
  siteProfiles: {},
  styleSamples: [],
  snippets: [],
};

const KEY = "settings";

const MAX_SNIPPETS = 50;
const SHORTCUT_RE = /^[a-z0-9][a-z0-9_-]*$/;

/** Keep only well-formed snippets: named, non-empty text, unique ids and
 * unique lowercase shortcuts; a duplicate or malformed shortcut simply drops
 * (the snippet stays insertable from the panel). */
export function normalizeSnippets(raw: unknown): Snippet[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const seenShortcuts = new Set<string>();
  const out: Snippet[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const s = item as Partial<Snippet>;
    const name = typeof s.name === "string" ? s.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
    const text = typeof s.text === "string" ? s.text.replace(/\r\n/g, "\n").slice(0, 5000) : "";
    if (!name || !text.trim()) continue;
    let id = typeof s.id === "string" && s.id.trim() ? s.id.trim().slice(0, 60) : `snip-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "snippet"}`;
    while (seenIds.has(id)) id = `${id}-2`;
    seenIds.add(id);
    let shortcut: string | undefined;
    if (typeof s.shortcut === "string") {
      const sc = s.shortcut.trim().replace(/^[:;]/, "").toLowerCase().slice(0, 24);
      if (sc && SHORTCUT_RE.test(sc) && !seenShortcuts.has(sc)) {
        seenShortcuts.add(sc);
        shortcut = sc;
      }
    }
    out.push(shortcut ? { id, name, text, shortcut } : { id, name, text });
    if (out.length >= MAX_SNIPPETS) break;
  }
  return out;
}

/** shortcut (bare, lowercase) -> snippet text, for the content module's fast path. */
export function snippetShortcuts(s: Pick<Settings, "snippets">): Map<string, string> {
  const map = new Map<string, string>();
  for (const snip of s.snippets ?? []) if (snip.shortcut) map.set(snip.shortcut, snip.text);
  return map;
}

export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Settings>;
  return {
    ...DEFAULT_SETTINGS,
    ...r,
    goals: { ...DEFAULT_GOALS, ...(r.goals ?? {}) },
    disabledSites: Array.isArray(r.disabledSites) ? r.disabledSites : [],
    dictionary: Array.isArray(r.dictionary) ? r.dictionary : [],
    engineUrl: typeof r.engineUrl === "string" && r.engineUrl ? r.engineUrl.replace(/\/+$/, "") : DEFAULT_ENGINE_URL,
    autoCorrect: r.autoCorrect !== false,
    siteProfiles: r.siteProfiles && typeof r.siteProfiles === "object" && !Array.isArray(r.siteProfiles)
      ? r.siteProfiles
      : {},
    styleSamples: Array.isArray(r.styleSamples)
      ? r.styleSamples.filter((s): s is string => typeof s === "string").slice(0, 8)
      : [],
    snippets: normalizeSnippets(r.snippets),
  };
}

/** Goals for a host, with optional per-site overrides (additive, no contract change). */
export function goalsForHost(s: Pick<Settings, "goals" | "siteProfiles">, host: string): Goals {
  const override = host ? (s.siteProfiles ?? {})[host.toLowerCase()] ?? {} : {};
  return { ...DEFAULT_GOALS, ...s.goals, ...override };
}

/** Known chat/social hosts that default to a casual tone. */
export const CASUAL_HOSTS = ["slack.com", "app.slack.com", "x.com", "twitter.com"];

/** Turn "Sound like me" into a concrete custom-rewrite instruction. */
export function styleInstruction(samples: readonly string[] = []): string {
  const clean = samples.map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean).slice(0, 5);
  if (!clean.length) {
    return "Rewrite in my own voice: plain, direct words and varied sentence length. Do not sound like a marketing brochure.";
  }
  const avgWords = Math.round(
    clean.reduce((n, s) => n + s.split(" ").length, 0) / clean.length,
  );
  return [
    "Rewrite in my own voice so it sounds like I wrote it.",
    `My typical sentence is about ${Math.max(6, Math.min(avgWords, 40))} words; vary the length naturally.`,
    "Match my plain, direct word choices from these examples of my writing:",
    clean.map((s) => `---\n${s.slice(0, 500)}`).join("\n"),
    "Keep the meaning and all facts. Do not copy the examples verbatim.",
  ].join("\n");
}

/** Save an accepted rewrite as a short style sample (capped, de-duplicated). */
export function withStyleSample(samples: readonly string[] = [], text: string): string[] {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, 600);
  if (clean.length < 20) return [...samples];
  const next = [clean, ...samples.filter((s) => s !== clean)];
  return next.slice(0, 5);
}

export async function getSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(KEY);
  return normalizeSettings(got[KEY]);
}

/** Shallow-merge a patch into the stored settings (read-modify-write). */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await getSettings();
  const next = normalizeSettings({ ...cur, ...patch });
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && changes[KEY]) cb(normalizeSettings(changes[KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function isSiteEnabled(s: Settings, host: string): boolean {
  return s.enabled && !s.disabledSites.includes(host);
}

export function inDictionary(s: Pick<Settings, "dictionary">, word: string): boolean {
  const w = word.trim().toLowerCase();
  return w.length > 0 && s.dictionary.some((d) => d.toLowerCase() === w);
}

export async function addToDictionary(word: string): Promise<Settings> {
  const s = await getSettings();
  const w = word.trim();
  if (!w || inDictionary(s, w)) return s;
  return updateSettings({ dictionary: [...s.dictionary, w].sort((a, b) => a.localeCompare(b)) });
}
