// Pure helpers for the options page (validated + unit-tested).

import { normalizeSnippets, type Snippet } from "../shared/settings";

export type Valid<T> = { ok: true; value: T } | { ok: false; error: string };

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** Accepts "example.com", "https://mail.example.com/inbox", "localhost" or an IPv4 address; returns the hostname. */
export function normalizeHost(input: string): Valid<string> {
  let s = input.trim().toLowerCase();
  if (!s) return { ok: false, error: "Enter a site, like example.com." };
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: "Only http and https sites can be listed." };
      s = u.hostname;
    } catch {
      return { ok: false, error: "That doesn't look like a web address." };
    }
  } else {
    // Allow "example.com/path" or "example.com:8080" typed without a scheme.
    s = s.replace(/[/?#].*$/, "").replace(/:\d+$/, "");
  }
  s = s.replace(/\.$/, "");
  if (s === "localhost" || IPV4.test(s)) return { ok: true, value: s };
  if (s.length > 253) return { ok: false, error: "That host name is too long." };
  const labels = s.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels[labels.length - 1])) {
    return { ok: false, error: "That doesn't look like a site. Try something like example.com." };
  }
  return { ok: true, value: s };
}

/** An http(s) origin (optionally with a path) for the engine; trailing slashes removed. */
export function validateEngineUrl(input: string): Valid<string> {
  const s = input.trim();
  if (!s) return { ok: false, error: "Enter the engine address, like http://127.0.0.1:8730." };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, error: "That isn't a valid URL. It should look like http://127.0.0.1:8730." };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: "The address must start with http:// or https://." };
  if (!u.hostname) return { ok: false, error: "The address needs a host, like 127.0.0.1." };
  if (u.username || u.password) return { ok: false, error: "Leave user names and passwords out of the address." };
  if (u.search || u.hash) return { ok: false, error: "Leave ? and # parts out of the address." };
  return { ok: true, value: (u.origin + u.pathname).replace(/\/+$/, "") };
}

/** One word (or short phrase) per line; trims, drops blanks/comments, de-duplicates case-insensitively. */
export function parseDictionary(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const w = raw.trim();
    if (!w || w.startsWith("#")) continue;
    const k = w.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

export function sortWords(list: string[]): string[] {
  return [...list].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Union of `list` and `add` (case-insensitive), sorted. `added` = how many were new. */
export function mergeWords(list: readonly string[], add: readonly string[]): { list: string[]; added: number } {
  const seen = new Set(list.map((w) => w.toLowerCase()));
  const next = [...list];
  let added = 0;
  for (const w of add) {
    const t = w.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    next.push(t);
    added++;
  }
  return { list: sortWords(next), added };
}

export function serializeDictionary(list: readonly string[]): string {
  return list.length ? sortWords([...list]).join("\n") + "\n" : "";
}

export function filterWords(list: readonly string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((w) => w.toLowerCase().includes(q)) : [...list];
}

/**
 * Snippet .txt exchange format — one snippet per block:
 *
 *     ;shortcut | Name
 *     First text line.
 *     Second text line.
 *
 * `; | Name` imports a snippet without a shortcut. The text is every line
 * until the next header (or end of file); blank lines at a block's edges are
 * dropped, blank lines inside the text are kept. Lines starting with `#`
 * between blocks are comments. A snippet whose name (case-insensitive) already
 * exists is skipped on import; a colliding or invalid shortcut imports the
 * snippet without it (the same rule the add form and normalizeSnippets use).
 */
export type SnippetDraft = { name: string; text: string; shortcut?: string };

const SNIPPET_HEADER = /^; *([a-z0-9][a-z0-9_-]{0,23})? *\| *(.*)$/i;

export function parseSnippetsFile(text: string): SnippetDraft[] {
  const out: SnippetDraft[] = [];
  let cur: SnippetDraft | null = null;
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const header = SNIPPET_HEADER.exec(raw);
    if (header) {
      cur = { name: header[2].trim(), text: "" };
      const sc = (header[1] ?? "").trim().toLowerCase();
      if (sc) cur.shortcut = sc;
      out.push(cur);
      continue;
    }
    if (!cur) {
      continue; // text before the first header (comments, prose) is ignored
    }
    cur.text += (cur.text ? "\n" : "") + raw;
  }
  for (const s of out) {
    // Trim only the block's outer blank lines; interior blanks are content.
    s.text = s.text.replace(/^\n+|\n+$/g, "");
  }
  return out.filter((s) => s.name && s.text.trim());
}

/** Union of `existing` and `incoming`, skipping name duplicates.
 * `added` = newly imported snippets; `duplicates` = skipped ones. */
export function mergeSnippets(
  existing: readonly Snippet[],
  incoming: readonly SnippetDraft[],
): { list: Snippet[]; added: number; duplicates: number } {
  const names = new Set(existing.map((s) => s.name.toLowerCase()));
  const fresh = incoming.filter((s) => {
    const k = s.name.trim().replace(/\s+/g, " ").toLowerCase();
    if (names.has(k)) return false;
    names.add(k);
    return true;
  });
  return {
    list: normalizeSnippets([...existing, ...fresh]),
    added: fresh.length,
    duplicates: incoming.length - fresh.length,
  };
}

/** The .txt form of `list`, ready to re-import (round-trips names, shortcuts
 * and multi-line text; text blocks are separated by one blank line). */
export function serializeSnippets(list: readonly Snippet[]): string {
  return list
    .map((s) => `;${s.shortcut ?? ""} | ${s.name}\n${s.text}`)
    .join("\n\n") + (list.length ? "\n" : "");
}
