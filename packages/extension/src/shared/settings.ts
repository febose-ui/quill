import type { Goals, Language, Quality } from "./contract";
import { DEFAULT_ENGINE_URL } from "./contract";

export type Theme = "system" | "light" | "dark";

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
  language: "en-US",
  theme: "system",
  quality: "fast",
  goals: DEFAULT_GOALS,
  engineUrl: DEFAULT_ENGINE_URL,
  showBadge: true,
  showRewrite: true,
};

const KEY = "settings";

export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Settings>;
  return {
    ...DEFAULT_SETTINGS,
    ...r,
    goals: { ...DEFAULT_GOALS, ...(r.goals ?? {}) },
    disabledSites: Array.isArray(r.disabledSites) ? r.disabledSites : [],
    dictionary: Array.isArray(r.dictionary) ? r.dictionary : [],
    engineUrl: typeof r.engineUrl === "string" && r.engineUrl ? r.engineUrl.replace(/\/+$/, "") : DEFAULT_ENGINE_URL,
  };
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
