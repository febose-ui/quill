import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";
import { settingsFlushed } from "../../src/popup/hooks";
import {
  filterWords, mergeWords, normalizeHost, parseDictionary, parseSnippetsFile, mergeSnippets, serializeSnippets, serializeDictionary, validateEngineUrl,
} from "../../src/options/validate";
import { Options } from "../../src/options/Options";
import { getSettings, type Snippet } from "../../src/shared/settings";

type AnyChrome = Record<string, any>;
const c = (globalThis as unknown as { chrome: AnyChrome }).chrome;

/** Wait until every queued settings write from the page landed in storage. */
const flushed = () => act(async () => { await settingsFlushed(); });

async function until(fn: () => boolean, ms = 2000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting for condition");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("options validation helpers", () => {
  it("normalizes hosts", () => {
    expect(normalizeHost("Example.COM")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeHost("https://www.example.com/path?q=1")).toEqual({ ok: true, value: "www.example.com" });
    expect(normalizeHost("example.com/inbox")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeHost("example.com:8080")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeHost("localhost")).toEqual({ ok: true, value: "localhost" });
    expect(normalizeHost("192.168.1.10")).toEqual({ ok: true, value: "192.168.1.10" });
    for (const bad of ["", "not a site", "example", "-bad.com", "ftp://example.com", "a..com", "1.2.3"]) {
      expect(normalizeHost(bad).ok, bad).toBe(false);
    }
  });

  it("validates the engine URL", () => {
    expect(validateEngineUrl("http://127.0.0.1:8730/")).toEqual({ ok: true, value: "http://127.0.0.1:8730" });
    expect(validateEngineUrl(" https://quill.local/api/ ")).toEqual({ ok: true, value: "https://quill.local/api" });
    expect(validateEngineUrl("ftp://x").ok).toBe(false);
    expect(validateEngineUrl("127.0.0.1:8730").ok).toBe(false);
    expect(validateEngineUrl("not a url").ok).toBe(false);
    expect(validateEngineUrl("http://a:b@host").ok).toBe(false);
    expect(validateEngineUrl("http://host/?x=1").ok).toBe(false);
    expect(validateEngineUrl("").ok).toBe(false);
  });

  it("parses, merges, filters and serializes dictionary words", () => {
    expect(parseDictionary("﻿foo\r\n\r\n  Bar \n# note\nFOO\nbaz qux\n")).toEqual(["foo", "Bar", "baz qux"]);
    expect(mergeWords(["zeta", "Alpha"], ["alpha", "beta", " "])).toEqual({ list: ["Alpha", "beta", "zeta"], added: 1 });
    expect(serializeDictionary(["b", "A"])).toBe("A\nb\n");
    expect(serializeDictionary([])).toBe("");
    expect(filterWords(["Kubernetes", "Brexit"], "KUB")).toEqual(["Kubernetes"]);
    expect(filterWords(["a", "b"], "  ")).toEqual(["a", "b"]);
  });

  it("parses snippet files: blocks, shortcuts, multi-line text, junk", () => {
    const file = [
      "# my snippets",
      "some preamble prose that is ignored",
      ";addr | Home address",
      "42 Example Street",
      "",
      "Exampleton, EX 1",
      ";  |  Sign-off  ",
      "Best,",
      "Alex",
      ";Thanks_Upper | Thanks note",
      "Thank you!",
    ].join("\r\n");
    expect(parseSnippetsFile(file)).toEqual([
      { name: "Home address", text: "42 Example Street\n\nExampleton, EX 1", shortcut: "addr" },
      { name: "Sign-off", text: "Best,\nAlex" },
      { name: "Thanks note", text: "Thank you!", shortcut: "thanks_upper" },
    ]);
    expect(parseSnippetsFile("﻿;no-text | Ghost\n; | \nplain line\n")).toEqual([]);
    expect(parseSnippetsFile("")).toEqual([]);
  });

  it("merges snippet imports: skips duplicate names, drops colliding shortcuts", () => {
    const existing: Snippet[] = [
      { id: "snip-sign-off", name: "Sign-off", text: "Best,\nAlex", shortcut: "sig" },
    ];
    const incoming = parseSnippetsFile(";sig | Other\nIts text.\n;new | New one\nFresh.\n");
    const m = mergeSnippets(existing, incoming);
    expect(m.added).toBe(2);
    expect(m.duplicates).toBe(0);
    expect(m.list.map((s) => s.name)).toEqual(["Sign-off", "Other", "New one"]);
    // The incoming ";sig" collides with the existing shortcut, so the second
    // snippet imports without one (the normalizeSnippets rule).
    expect(m.list[1].shortcut).toBeUndefined();
    expect(m.list[0].shortcut).toBe("sig");
    // Re-importing the same names skips them entirely.
    const again = mergeSnippets(m.list, incoming);
    expect(again).toMatchObject({ added: 0, duplicates: 2 });
    expect(again.list).toHaveLength(3);
  });

  it("round-trips snippets through export and import", () => {
    const list: Snippet[] = [
      { id: "a", name: "Home address", text: "42 Example Street\n\nExampleton, EX 1", shortcut: "addr" },
      { id: "b", name: "Sign-off", text: "Best,\nAlex" },
    ];
    const exported = serializeSnippets(list);
    expect(exported).toBe(";addr | Home address\n42 Example Street\n\nExampleton, EX 1\n\n; | Sign-off\nBest,\nAlex\n");
    const back = mergeSnippets([], parseSnippetsFile(exported)).list;
    expect(back.map((s) => ({ name: s.name, text: s.text, shortcut: s.shortcut }))).toEqual(
      list.map((s) => ({ name: s.name, text: s.text, shortcut: s.shortcut })),
    );
    expect(serializeSnippets([])).toBe("");
  });
});

describe("<Options>", () => {
  let root: HTMLElement;

  beforeEach(() => {
    c.__reset();
    root = document.createElement("div");
    document.body.appendChild(root);
    document.documentElement.removeAttribute("data-theme");
    c.runtime.getManifest = () => ({ name: "Quill", version: "0.1.0", description: "Quill: your personal writing assistant." });
    c.runtime.sendMessage = vi.fn(async () => ({ ok: true, data: { ok: true, version: "4.5.6", rules: true, ai: true } }));
    c.commands.getAll = vi.fn(async () => [
      { name: "_execute_action", description: "", shortcut: "Alt+Shift+P" },
      { name: "open-sidebar", description: "Open the Quill sidebar", shortcut: "" },
    ]);
    c.tabs.create = vi.fn(async () => ({}));
  });
  afterEach(() => { render(null, root); root.remove(); });

  async function mount() {
    await act(async () => { render(<Options />, root); });
    await until(() => !!root.querySelector("#general"));
  }

  it("switches theme live and saves it", async () => {
    await mount();
    await act(async () => { (root.querySelector('[data-group="theme"] [data-value="dark"]') as HTMLButtonElement).click(); });
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await until(() => root.querySelector('[data-testid="saved"]')!.classList.contains("is-shown"));
    expect(((await flushed(), await getSettings())).theme).toBe("dark");
    await act(async () => { (root.querySelector('[data-group="theme"] [data-value="system"]') as HTMLButtonElement).click(); });
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("persists language and quality", async () => {
    await mount();
    await act(async () => { (root.querySelector('[data-group="language"] [data-value="auto"]') as HTMLButtonElement).click(); });
    await act(async () => { (root.querySelector('[data-group="quality"] [data-value="best"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-group="quality"] [data-value="best"]')?.getAttribute("aria-checked") === "true");
    const s = (await flushed(), await getSettings());
    expect([s.language, s.quality]).toEqual(["auto", "best"]);
  });

  it("adds words with Enter, removes with undo", async () => {
    await mount();
    const input = root.querySelector('[data-testid="dict-input"]') as HTMLInputElement;
    await act(async () => {
      type(input, "Quillify");
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await until(() => root.querySelector('[data-testid="dict-count"]')!.textContent === "1 word");
    expect(((await flushed(), await getSettings())).dictionary).toEqual(["Quillify"]);

    await act(async () => { (root.querySelector('[aria-label="Remove Quillify"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="dict-count"]')!.textContent === "0 words");
    expect(document.querySelector('[data-testid="toast"]')!.textContent).toContain("Removed “Quillify”");
    await act(async () => { (document.querySelector('[data-testid="toast"] button') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="dict-count"]')!.textContent === "1 word");
    expect(((await flushed(), await getSettings())).dictionary).toEqual(["Quillify"]);
  });

  it("snippets: add with a shortcut, reject duplicates, remove with undo", async () => {
    await mount();
    const name = root.querySelector('[data-testid="snip-name"]') as HTMLInputElement;
    const sc = root.querySelector('[data-testid="snip-shortcut"]') as HTMLInputElement;
    const text = root.querySelector('[data-testid="snip-text"]') as HTMLTextAreaElement;

    await act(async () => {
      type(name, "Thanks");
      type(sc, ";thanks");
      type(text, "Thank you so much!");
    });
    await act(async () => { (root.querySelector('[data-testid="snip-add"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="snip-count"]')!.textContent === "1 snippet");
    expect(((await flushed(), await getSettings())).snippets).toEqual([
      { id: "snip-thanks", name: "Thanks", text: "Thank you so much!", shortcut: "thanks" },
    ]);
    await until(() => !!root.querySelector('[data-testid="snip-sc"]'));

    // A duplicate name is refused with a note, and nothing is saved.
    await act(async () => { type(name, "thanks"); type(text, "again"); });
    await act(async () => { (root.querySelector('[data-testid="snip-add"]') as HTMLButtonElement).click(); });
    await until(() => !!((root.querySelector('.o-snips-actions [role="status"]') as HTMLElement | null)?.textContent ?? "").includes("already exists"));
    expect(((await flushed(), await getSettings())).snippets).toHaveLength(1);

    // Remove, then undo from the toast.
    await act(async () => { (root.querySelector('[aria-label="Remove Thanks"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="snip-count"]')!.textContent === "0 snippets");
    expect(document.querySelector('[data-testid="toast"]')!.textContent).toContain("Removed “Thanks”");
    await act(async () => { (document.querySelector('[data-testid="toast"] button') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="snip-count"]')!.textContent === "1 snippet");
    expect(((await flushed(), await getSettings())).snippets).toHaveLength(1);
  });

  it("rejects invalid sites and adds valid ones", async () => {
    await mount();
    const input = root.querySelector('[data-testid="site-input"]') as HTMLInputElement;
    await act(async () => { type(input, "nope"); });
    await act(async () => { (root.querySelector('[data-testid="site-add"]') as HTMLButtonElement).click(); });
    expect(root.querySelector('[data-testid="site-error"]')!.textContent).toMatch(/doesn't look like a site/);
    await act(async () => { type(input, "https://Docs.Example.com/x"); });
    await act(async () => { (root.querySelector('[data-testid="site-add"]') as HTMLButtonElement).click(); });
    await until(() => !!root.querySelector('[data-host="docs.example.com"]'));
    expect(((await flushed(), await getSettings())).disabledSites).toEqual(["docs.example.com"]);
  });

  it("validates the engine URL and tests the connection", async () => {
    await mount();
    const input = root.querySelector('[data-testid="engine-url"]') as HTMLInputElement;
    await act(async () => {
      type(input, "ftp://nope");
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(root.querySelector('[data-testid="engine-url-error"]')!.textContent).toMatch(/http:\/\/ or https:\/\//);
    await act(async () => { type(input, "http://127.0.0.1:9999/"); });
    await act(async () => { (root.querySelector('[data-testid="engine-test"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="engine-test-result"]')?.getAttribute("data-state") === "ok");
    expect(root.querySelector('[data-testid="engine-test-version"]')!.textContent).toBe("v4.5.6");
    expect(((await flushed(), await getSettings())).engineUrl).toBe("http://127.0.0.1:9999");
  });

  it("lists shortcuts (with fallbacks) and opens the browser shortcut page", async () => {
    await mount();
    await until(() => !!root.querySelector('[data-command="open-sidebar"]'));
    expect(root.querySelector('[data-command="_execute_action"]')!.textContent).toContain("Open the Quill popup");
    expect(root.querySelector('[data-command="open-sidebar"]')!.textContent).toContain("not set");
    await act(async () => { (root.querySelector('[data-testid="open-shortcuts"]') as HTMLButtonElement).click(); });
    expect(c.tabs.create).toHaveBeenCalledWith({ url: "chrome://extensions/shortcuts" });
    expect(root.querySelector('[data-testid="about-version"]')!.textContent).toBe("v0.1.0");
  });
});
