// What a "Generate reply" request is replying to: the open Gmail thread, the post
// above a social reply box, or the page text near the field.
import { isBlock } from "../adapters/textModel";

export const GMAIL_CONTEXT_BUDGET = 6000;
export const PAGE_CONTEXT_BUDGET = 4000;
/** How many posts before a reply box make up the thread (question + latest answers). */
export const MAX_THREAD_POSTS = 4;

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "IFRAME", "INPUT", "TEXTAREA", "SELECT",
  "BUTTON", "IMG", "VIDEO", "AUDIO", "OBJECT", "QUILL-ROOT", "NAV", "FOOTER",
]);
const EDITABLE = new Set(["", "true", "plaintext-only"]);

function hiddenEl(el: Element): boolean {
  const h = el as HTMLElement;
  if (h.hidden || el.getAttribute("aria-hidden") === "true") return true;
  if (h.style?.display === "none" || h.style?.visibility === "hidden") return true;
  const cv = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (el.isConnected && typeof cv === "function") {
    // Only meaningful in a real layout engine. display:contents has no box but its children show.
    try {
      if (!cv.call(el, { visibilityProperty: true })) return getComputedStyle(el).display !== "contents";
    } catch { /* ignore */ }
  }
  return false;
}

/**
 * Text of a subtree the way a reader sees it: whitespace collapsed, block
 * boundaries and <br> as newlines; skips hidden nodes, Quill's own UI and other
 * editable fields (so a half-written draft never ends up in its own context).
 */
export function readableText(root: Node, skip?: (el: Element) => boolean, stopAt?: Node): string {
  const out: string[] = [];
  let pendingBreak = false;
  let stopped = false;
  const br = () => { out.push("\n"); pendingBreak = false; };
  const walk = (n: Node, isRoot: boolean) => {
    if (stopped) return;
    if (n === stopAt) { stopped = true; return; }
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n as Text).data.replace(/[\s ]+/g, " ");
      // Inter-block indentation in the HTML source is not content.
      if (!t.trim() && (pendingBreak || !out.length)) return;
      if (pendingBreak) br();
      out.push(t);
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE && n.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      const tag = el.tagName.toUpperCase();
      if (!isRoot) {
        if (SKIP_TAGS.has(tag) || el.hasAttribute("data-quill-ui") || EDITABLE.has(el.getAttribute("contenteditable") ?? "-")
          || hiddenEl(el) || skip?.(el)) {
          if (isBlock(el) && out.length) pendingBreak = true;
          return;
        }
      }
      if (tag === "BR") { br(); return; }
      const block = !isRoot && isBlock(el);
      if (block) pendingBreak = true;
      for (let c = el.firstChild; c; c = c.nextSibling) walk(c, false);
      if (block) pendingBreak = true;
      return;
    }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c, false);
  };
  walk(root, true);
  return out.join("")
    .split("\n").map((l) => l.replace(/ {2,}/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function leafTexts(el: Element): string[] {
  const out: string[] = [];
  const w = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = (n as Text).data.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
  }
  return out;
}

export function trimHead(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 1)).trimEnd() + "…";
}

export function trimTail(text: string, max: number): string {
  return text.length <= max ? text : "…" + text.slice(text.length - Math.max(0, max - 1)).trimStart();
}

const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const contains = (a: Node, b: Node) => a !== b && a.contains(b);

// ------------------------------------------------------------------ Gmail

export function isGmailHost(host: string): boolean {
  return host === "mail.google.com";
}

/** A Gmail compose / reply body. */
export function isGmailBody(el: Element): boolean {
  if (!el.matches('[contenteditable][role="textbox"]')) return false;
  return el.classList.contains("g_editable") || el.getAttribute("g_editable") === "true" || /message body/i.test(el.getAttribute("aria-label") ?? "");
}

/** "reply" when the body answers an open thread, "compose" for a new message. */
export function gmailMode(field: Element, doc: Document = field.ownerDocument): "reply" | "compose" {
  const dialog = field.closest('[role="dialog"]');
  if (dialog) {
    const subject = (dialog.querySelector<HTMLInputElement>('input[name="subjectbox"]')?.value ?? "").trim();
    if (!/^(re|fwd?|aw|wg|sv|antw)\s*:/i.test(subject)) return "compose";
  }
  return gmailMessageBodies(doc).length ? "reply" : "compose";
}

function gmailMessageBodies(doc: Document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(".a3s")).filter((el) => !el.parentElement?.closest(".a3s"));
}

/** Sender shown in the header of the message that `body` belongs to. */
export function gmailSender(body: Element): string {
  for (let p = body.parentElement; p && p !== body.ownerDocument.body; p = p.parentElement) {
    const names = p.querySelectorAll(".gD");
    if (!names.length) continue;
    // The smallest ancestor with a sender must not also hold another message.
    const others = Array.from(p.querySelectorAll(".a3s")).some((x) => x !== body && !body.contains(x) && !x.contains(body));
    if (others) return "";
    const g = names[0];
    return (g.getAttribute("name") || g.textContent || g.getAttribute("email") || "").trim();
  }
  return "";
}

const GMAIL_QUOTED = ".gmail_quote, .gmail_extra, .yj6qo, .ajU, .adL > .im";

/** Subject + the last 3 message bodies of the open thread, newest kept whole first, ~6,000 chars. */
export function gmailThreadContext(doc: Document, budget = GMAIL_CONTEXT_BUDGET): string {
  const subject = (doc.querySelector("h2.hP")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const entries = gmailMessageBodies(doc).slice(-3)
    .map((b) => ({ who: gmailSender(b), text: readableText(b, (el) => el.matches(GMAIL_QUOTED)) }))
    .filter((e) => e.text);
  const head = subject ? `Subject: ${subject}` : "";
  let remaining = budget - head.length - 2;
  const parts: string[] = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const label = e.who ? `${e.who}:\n` : "";
    const room = remaining - label.length - 2;
    if (room < 80 && parts.length) break;
    const text = trimHead(e.text, Math.max(1, room));
    parts.unshift(label + text);
    remaining -= label.length + text.length + 2;
  }
  return [head, ...parts].filter(Boolean).join("\n\n");
}

/** Subject typed into a Gmail compose window, if any. */
export function gmailComposeSubject(field: Element): string {
  const box = field.closest('[role="dialog"], .M9, .ip, .aoI') ?? field.ownerDocument;
  return (box.querySelector<HTMLInputElement>('input[name="subjectbox"]')?.value ?? "").trim();
}

// ------------------------------------------------------------------ other sites

/** X/Twitter: the nearest post above the reply box (with its author). */
export function tweetContext(field: Element, doc: Document = field.ownerDocument): string | null {
  const tweets = Array.from(doc.querySelectorAll('[data-testid="tweetText"]')).filter((t) => !contains(field, t) && !contains(t, field));
  if (!tweets.length) return null;
  const above = tweets.filter((t) => follows(t, field));
  const t = above.length ? above[above.length - 1] : tweets[0];
  const text = readableText(t);
  if (!text) return null;
  const art = t.closest('article, [role="article"]');
  const nameEl = art?.querySelector('[data-testid="User-Name"]');
  // Display name and @handle (X renders them as separate leaf nodes; the time comes after).
  const author = nameEl ? leafTexts(nameEl).filter((t) => t !== "·").slice(0, 2).join(" ") : "";
  return trimHead(author ? `${author}:\n${text}` : text, PAGE_CONTEXT_BUDGET);
}

/**
 * The post/comment the field replies to: the closest <article>, <blockquote> or
 * [role=article] that starts before the field (an enclosing one counts).
 * Quotes nested inside an earlier comment resolve to that whole comment.
 */
export function postContext(field: Element, doc: Document = field.ownerDocument): string | null {
  const SEL = 'article, blockquote, [role="article"]';
  const cands = Array.from(doc.querySelectorAll(SEL))
    .filter((c) => !contains(field, c) && c !== field && (follows(c, field) || contains(c, field)));
  // Outermost posts before the field (a quote inside a post is part of that post), newest last.
  const posts: Element[] = [];
  for (let i = cands.length - 1; i >= 0 && posts.length < MAX_THREAD_POSTS; i--) {
    let c = cands[i];
    for (let p = c.parentElement?.closest(SEL); p; p = p.parentElement?.closest(SEL)) {
      if (contains(p, field)) break;
      c = p;
    }
    if (posts.some((x) => x === c || contains(x, c))) continue;
    if (readableText(c).replace(/\s+/g, "").length >= 12) posts.unshift(c);
  }
  if (!posts.length) return null;
  // The thread oldest-first; when long, the oldest part is what gets cut.
  return trimTail(posts.map((c) => readableText(c)).join("\n\n"), PAGE_CONTEXT_BUDGET);
}

/** Text of main/article content just before the field (the last ~4,000 chars of it). */
export function nearbyText(field: Element, doc: Document = field.ownerDocument): string {
  const container = field.closest('main, [role="main"], article') ?? doc.body;
  if (!container) return "";
  const before = readableText(container, undefined, field);
  if (before.replace(/\s+/g, "").length >= 12) return trimTail(before, PAGE_CONTEXT_BUDGET);
  return trimHead(readableText(container), PAGE_CONTEXT_BUDGET);
}

export type ReplyContext = {
  context: string;
  /** reply = answering something on the page; compose = writing from scratch. */
  mode: "reply" | "compose";
  source: "gmail" | "x" | "post" | "page" | "none";
};

/** Build the context for a reply in `field`. `pageSelection` is text the user selected on the page (outside fields). */
export function buildReplyContext(field: Element, host: string, pageSelection = ""): ReplyContext {
  const doc = field.ownerDocument;
  const sel = pageSelection.trim() ? `Selected text:\n${trimHead(pageSelection.trim(), PAGE_CONTEXT_BUDGET)}` : "";
  const join = (...parts: string[]) => parts.filter(Boolean).join("\n\n");
  if (isGmailHost(host) && isGmailBody(field)) {
    if (gmailMode(field, doc) === "reply") return { context: join(sel, gmailThreadContext(doc)), mode: "reply", source: "gmail" };
    const subject = gmailComposeSubject(field);
    return { context: join(sel, subject ? `Subject: ${subject}` : ""), mode: "compose", source: sel || subject ? "gmail" : "none" };
  }
  const tweet = tweetContext(field, doc);
  if (tweet) return { context: trimHead(join(sel, tweet), PAGE_CONTEXT_BUDGET), mode: "reply", source: "x" };
  const post = postContext(field, doc);
  if (post) return { context: trimHead(join(sel, post), PAGE_CONTEXT_BUDGET), mode: "reply", source: "post" };
  const near = nearbyText(field, doc);
  if (near || sel) return { context: trimHead(join(sel, near), PAGE_CONTEXT_BUDGET), mode: "reply", source: near ? "page" : "none" };
  return { context: "", mode: "compose", source: "none" };
}
