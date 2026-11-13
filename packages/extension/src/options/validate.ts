// Pure helpers for the options page (validated + unit-tested).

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
