import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToDictionary, DEFAULT_GOALS, DEFAULT_SETTINGS, getSettings, hostOf, inDictionary, isSiteEnabled, normalizeSettings,
  onSettingsChanged, updateSettings,
} from "../../src/shared/settings";
import { DEFAULT_ENGINE_URL } from "../../src/shared/contract";

const chromeStub = () => (globalThis as unknown as { chrome: { __reset(): void; storage: { local: { set(i: object): Promise<void>; get(k: string): Promise<Record<string, unknown>> } } } }).chrome;

beforeEach(() => chromeStub().__reset());

describe("normalizeSettings", () => {
  it("fills every default for missing or junk input", () => {
    for (const raw of [undefined, null, 42, "x", {}, []]) expect(normalizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });
  it("merges partial goals over the defaults", () => {
    expect(normalizeSettings({ goals: { formality: "formal" } }).goals).toEqual({ ...DEFAULT_GOALS, formality: "formal" });
  });
  it("replaces non-array lists with empty arrays", () => {
    const s = normalizeSettings({ dictionary: "Quill", disabledSites: { a: 1 } });
    expect(s.dictionary).toEqual([]);
    expect(s.disabledSites).toEqual([]);
  });
  it("strips trailing slashes from the engine URL and falls back when empty", () => {
    expect(normalizeSettings({ engineUrl: "http://127.0.0.1:9999///" }).engineUrl).toBe("http://127.0.0.1:9999");
    expect(normalizeSettings({ engineUrl: "" }).engineUrl).toBe(DEFAULT_ENGINE_URL);
    expect(normalizeSettings({ engineUrl: 5 }).engineUrl).toBe(DEFAULT_ENGINE_URL);
  });
  it("keeps valid values and does not share default objects", () => {
    const s = normalizeSettings({ theme: "dark", quality: "best", showBadge: false });
    expect([s.theme, s.quality, s.showBadge]).toEqual(["dark", "best", false]);
    s.goals.audience = "expert";
    expect(DEFAULT_SETTINGS.goals.audience).toBe("general");
  });
});

describe("storage round trip", () => {
  it("getSettings returns defaults when nothing is stored", async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it("updateSettings merges a patch and persists normalized settings", async () => {
    await updateSettings({ theme: "light" });
    const s = await updateSettings({ engineUrl: "http://localhost:1/" });
    expect(s.theme).toBe("light");
    expect(s.engineUrl).toBe("http://localhost:1");
    expect((await chromeStub().storage.local.get("settings")).settings).toEqual(s);
  });
  it("onSettingsChanged fires with normalized settings and unsubscribes", async () => {
    const cb = vi.fn();
    const off = onSettingsChanged(cb);
    await updateSettings({ showRewrite: false });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toEqual({ ...DEFAULT_SETTINGS, showRewrite: false });
    // Unrelated keys do not fire.
    await chromeStub().storage.local.set({ other: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    await updateSettings({ showRewrite: true });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("dictionary", () => {
  it("inDictionary is case-insensitive, trims, and ignores empty words", () => {
    const s = { dictionary: ["Quill", "Lisboa"] };
    expect(inDictionary(s, "quill")).toBe(true);
    expect(inDictionary(s, "  LISBOA ")).toBe(true);
    expect(inDictionary(s, "Lisbon")).toBe(false);
    expect(inDictionary(s, "   ")).toBe(false);
  });
  it("addToDictionary trims, dedupes case-insensitively and keeps the list sorted", async () => {
    await addToDictionary("  Zed ");
    await addToDictionary("alpha");
    await addToDictionary("ALPHA");
    const s = await addToDictionary("Mike");
    expect(s.dictionary).toEqual(["alpha", "Mike", "Zed"]);
    expect((await addToDictionary("")).dictionary).toEqual(["alpha", "Mike", "Zed"]);
  });
});

describe("sites", () => {
  it("hostOf parses hostnames and survives junk", () => {
    expect(hostOf("https://mail.google.com/mail/u/0/#inbox")).toBe("mail.google.com");
    expect(hostOf("http://127.0.0.1:8730/x")).toBe("127.0.0.1");
    expect(hostOf("not a url")).toBe("");
  });
  it("isSiteEnabled honours the master switch and the per-site list", () => {
    expect(isSiteEnabled(DEFAULT_SETTINGS, "x.com")).toBe(true);
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, disabledSites: ["x.com"] }, "x.com")).toBe(false);
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, disabledSites: ["x.com"] }, "www.x.com")).toBe(true);
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, enabled: false }, "x.com")).toBe(false);
  });
});
