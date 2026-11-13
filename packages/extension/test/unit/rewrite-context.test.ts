import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildReplyContext, gmailMode, gmailSender, gmailThreadContext, isGmailBody, nearbyText, postContext,
  readableText, trimHead, trimTail, tweetContext,
} from "../../src/content/rewrite/replyContext";

const fixture = (name: string) => new DOMParser().parseFromString(readFileSync(resolve(__dirname, "../fixtures", name), "utf8"), "text/html");
const html = (body: string) => new DOMParser().parseFromString(`<!doctype html><html><body>${body}</body></html>`, "text/html");

describe("readableText", () => {
  it("collapses whitespace and turns blocks and <br> into line breaks", () => {
    const d = html(`<div id="r">  Hello
      <b>big</b>   world<p>Para two</p><div>Line<br>break</div><span> tail </span></div>`);
    expect(readableText(d.getElementById("r")!)).toBe("Hello big world\nPara two\nLine\nbreak\ntail");
  });
  it("skips hidden nodes, scripts, buttons, Quill UI and editable fields", () => {
    const d = html(`<div id="r">Keep<span hidden>hidden</span><script>x()</script><button>Btn</button>
      <span style="display:none">none</span><span aria-hidden="true">aria</span><quill-root>ui</quill-root>
      <div contenteditable="true">my draft</div><textarea>draft2</textarea> this</div>`);
    expect(readableText(d.getElementById("r")!)).toBe("Keep\nthis");
  });
  it("stops at a given node", () => {
    const d = html(`<div id="r"><p>before</p><p id="stop">at</p><p>after</p></div>`);
    expect(readableText(d.getElementById("r")!, undefined, d.getElementById("stop")!)).toBe("before");
  });
});

describe("trimming", () => {
  it("trims long text from the head or the tail with an ellipsis", () => {
    expect(trimHead("abcdefghij", 5)).toBe("abcd…");
    expect(trimTail("abcdefghij", 5)).toBe("…ghij");
    expect(trimHead("short", 50)).toBe("short");
  });
});

describe("Gmail", () => {
  const d = fixture("gmail.html");
  const reply = d.getElementById(":r1")!;
  const compose = d.getElementById(":s9")!;

  it("recognises the compose body", () => {
    expect(isGmailBody(reply)).toBe(true);
    expect(isGmailBody(d.querySelector('input[name="subjectbox"]')!)).toBe(false);
  });
  it("tells a thread reply from a new message", () => {
    expect(gmailMode(reply, d)).toBe("reply");
    expect(gmailMode(compose, d)).toBe("compose");
    d.querySelector<HTMLInputElement>('#new-message input[name="subjectbox"]')!.value = "Re: Q3 launch checklist";
    expect(gmailMode(compose, d)).toBe("reply");
    d.querySelector<HTMLInputElement>('#new-message input[name="subjectbox"]')!.value = "";
  });
  it("finds each message's sender", () => {
    const bodies = d.querySelectorAll(".a3s");
    expect(gmailSender(bodies[0])).toBe("Alex Rivera");
    expect(gmailSender(bodies[1])).toBe("Jordan Lee");
  });
  it("builds subject + messages with senders, without quoted history", () => {
    const c = gmailThreadContext(d);
    expect(c.startsWith("Subject: Q3 launch checklist\n\nAlex Rivera:\nHi Sam,")).toBe(true);
    expect(c).toContain("Could you confirm the venue booking by Thursday?\nWe also need the final headcount for catering.");
    expect(c).toContain("\n\nJordan Lee:\nAdding to this: the venue asked whether we want the terrace room");
    expect(c).not.toContain("QUOTED-HISTORY");
    expect(c.indexOf("Alex Rivera:")).toBeLessThan(c.indexOf("Jordan Lee:"));
  });
  it("keeps only the last 3 messages and stays within the budget, newest kept first", () => {
    const parts = Array.from({ length: 5 }, (_, i) =>
      `<div class="adn"><span class="gD" name="Person ${i}">P${i}</span><div class="a3s">${`Message ${i} `.repeat(i === 4 ? 50 : 400)}</div></div>`).join("");
    const big = html(`<h2 class="hP">Long thread</h2>${parts}`);
    const c = gmailThreadContext(big, 6000);
    expect(c.length).toBeLessThanOrEqual(6000);
    expect(c).not.toContain("Person 0:");
    expect(c).not.toContain("Person 1:");
    expect(c).toContain("Person 4:\n" + "Message 4 ".repeat(50).trim());
    expect(c).toContain("Person 3:");
    expect(c).toContain("…");
  });
  it("buildReplyContext uses the thread for replies and the subject for new mail", () => {
    const r = buildReplyContext(reply, "mail.google.com");
    expect(r.mode).toBe("reply");
    expect(r.source).toBe("gmail");
    expect(r.context).toContain("Alex Rivera:");
    d.querySelector<HTMLInputElement>('#new-message input[name="subjectbox"]')!.value = "Dinner on Friday";
    const n = buildReplyContext(compose, "mail.google.com");
    expect(n).toEqual({ context: "Subject: Dinner on Friday", mode: "compose", source: "gmail" });
  });
  it("adds a page selection on top", () => {
    const r = buildReplyContext(reply, "mail.google.com", "the terrace room");
    expect(r.context.startsWith("Selected text:\nthe terrace room\n\nSubject:")).toBe(true);
  });
});

describe("X-like page", () => {
  const d = fixture("social.html");
  const box = d.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]')!;
  it("uses the nearest post above the reply box, with its author", () => {
    const c = tweetContext(box, d)!;
    expect(c).toBe("Priya Natarajan @priyabuilds:\nWe just open-sourced our tiny offline-first notes app. Would love feedback on the sync engine before v1!");
    expect(buildReplyContext(box, "x.com").source).toBe("x");
  });
});

describe("other pages", () => {
  const d = fixture("rewrite-forum.html");
  const field = d.getElementById("reply")!;
  it("uses the thread before the field: the question, then the answer (with its quote, not repeated)", () => {
    const c = postContext(field, d)!;
    expect(c).toBe("morgan_dev\nDoes the app support offline sync?\nI travel a lot and need my notes on the plane. Does the desktop app keep working offline and sync later?\n\nsupport_team\nYes! Offline mode is on by default in version 4.2 and later. Changes sync when you reconnect.\nTip: check Settings > Sync to see pending changes.");
    expect(c).not.toContain("Hidden menu text");
    expect(buildReplyContext(field, "forum.example").source).toBe("post");
  });
  it("keeps the latest posts of a long thread and cuts the oldest", () => {
    const posts = Array.from({ length: 8 }, (_, i) => `<article><p>Post ${i + 1}: ${"lorem ipsum ".repeat(i === 7 ? 10 : 120)}</p></article>`).join("");
    const p = html(`${posts}<textarea id="f"></textarea>`);
    const c = postContext(p.getElementById("f")!, p)!;
    expect(c.length).toBeLessThanOrEqual(4000);
    expect(c).not.toContain("Post 4:");
    expect(c).toContain("Post 8:");
    expect(c.startsWith("…")).toBe(true);
  });
  it("an enclosing article counts as the post being answered", () => {
    const p = html(`<article id="a"><p>The original post text is right here.</p><form><textarea id="f"></textarea></form></article><article><p>A later post, after the field.</p></article>`);
    expect(postContext(p.getElementById("f")!, p)).toBe("The original post text is right here.");
  });
  it("falls back to main text right before the field, trimmed to 4,000 chars", () => {
    const long = "Words before the field. ".repeat(400);
    const p = html(`<header>Site header</header><main><p>${long}</p><p>Closest line.</p><textarea id="f"></textarea><p>After the field.</p></main>`);
    const t = nearbyText(p.getElementById("f")!, p);
    expect(t.length).toBeLessThanOrEqual(4000);
    expect(t.endsWith("Closest line.")).toBe(true);
    expect(t.startsWith("…")).toBe(true);
    expect(t).not.toContain("After the field");
    expect(t).not.toContain("Site header");
  });
  it("is empty when the page has nothing to reply to", () => {
    const p = html(`<textarea id="f"></textarea>`);
    expect(buildReplyContext(p.getElementById("f")!, "example.com")).toEqual({ context: "", mode: "compose", source: "none" });
  });
});
