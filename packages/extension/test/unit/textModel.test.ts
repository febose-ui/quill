import { beforeEach, describe, expect, it } from "vitest";
import { buildTextModel, offsetOf, pointAt, rangeFor, styleCuts, touchesAtomic, type TextModel } from "../../src/content/adapters/textModel";

let root: HTMLElement;
const model = (html: string): TextModel => {
  root.innerHTML = html;
  return buildTextModel(root);
};
const text = (html: string) => model(html).text;

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  root.setAttribute("contenteditable", "true");
  document.body.appendChild(root);
});

describe("buildTextModel: flattening", () => {
  it("plain text and inline formatting", () => {
    expect(text("Hello <b>bold <i>and</i></b> <span>plain</span>")).toBe("Hello bold and plain");
  });
  it("one break per block boundary, none at the edges", () => {
    expect(text("<p>One</p><p>Two</p><p>Three</p>")).toBe("One\nTwo\nThree");
    expect(text("<div><div><p>Nested</p></div></div><div>Next</div>")).toBe("Nested\nNext");
    expect(text("Bare<div>Block</div>Tail")).toBe("Bare\nBlock\nTail");
  });
  it("<br> between content is a line break", () => {
    expect(text("a<br>b")).toBe("a\nb");
    expect(text("<p>a<br>b</p><p>c</p>")).toBe("a\nb\nc");
    expect(text("<p><span>a<br></span>b</p>")).toBe("a\nb");
  });
  it("a trailing <br> after text adds nothing", () => {
    expect(text("<p>Hello<br></p><p>x</p>")).toBe("Hello\nx");
    expect(text("<p><span>Hello<br></span></p><p>x</p>")).toBe("Hello\nx");
    expect(text("Hello<br>")).toBe("Hello");
  });
  it("a placeholder <br> on an empty line IS that line (Gmail, ProseMirror, Lexical, Quill.js)", () => {
    expect(text("Hi Sam,<div><br></div><div>Body</div>")).toBe("Hi Sam,\n\nBody");
    expect(text("<p>a</p><p><br></p><p><br></p><p>b</p>")).toBe("a\n\n\nb");
    expect(text("<div>Hello<br><br></div><div>x</div>")).toBe("Hello\n\nx");
    expect(text("<p><br></p><p>x</p>")).toBe("\nx");
    // ProseMirror: hard_break followed by its trailing-break placeholder.
    expect(text('<p>a<br><br class="ProseMirror-trailingBreak"></p><p>b</p>')).toBe("a\n\nb");
    // Draft.js empty block.
    expect(text('<div data-block="true"><div><span><br data-text="true"></span></div></div><div data-block="true"><div><span><span data-text="true">x</span></span></div></div>')).toBe("\nx");
  });
  it("empty lines at the end and an empty editor read as no text", () => {
    expect(text("<p><br></p>")).toBe("");
    expect(text("<p>a</p><p><br></p><p><br></p>")).toBe("a");
    expect(text("")).toBe("");
  });
  it("NBSP reads as a space with offsets unchanged", () => {
    const m = model("a b&nbsp;&nbsp;c");
    expect(m.text).toBe("a b  c");
    expect(m.text.length).toBe(6);
  });
  it("skips scripts, styles, form controls, images, hidden and Quill UI", () => {
    expect(text('a<script>x()</script><style>p{}</style><button>Send</button><img alt="pic">b<span hidden>no</span><span data-quill-ui="x">ui</span>c')).toBe("abc");
  });
  it("skips caret placeholders (Slate zero-width spans) and Slate placeholders", () => {
    const slateEmpty = '<div data-slate-node="element"><span data-slate-node="text"><span data-slate-leaf="true"><span data-slate-zero-width="n" data-slate-length="0">﻿<br></span></span></span></div>';
    const slateLine = (t: string) => `<div data-slate-node="element"><span data-slate-node="text"><span data-slate-leaf="true"><span data-slate-string="true">${t}</span></span></span></div>`;
    expect(text(slateLine("one") + slateEmpty + slateLine("two"))).toBe("one\n\ntwo");
    expect(text('<div><span data-slate-placeholder="true" contenteditable="false">Message #general</span>﻿<br></div>')).toBe("");
    expect(text("a<span>​</span>b")).toBe("ab");
  });
  it("ignores source-formatting whitespace between blocks", () => {
    expect(text("\n  <p>a</p>\n  <p>b</p>\n")).toBe("a\nb");
    // ...but not whitespace inside a line.
    expect(text("<p>a <b>b</b> c</p>")).toBe("a b c");
  });
  it("contenteditable=false islands are text, flagged atomic", () => {
    const m = model('<p>Ping <span contenteditable="false">@Sam Lee</span> about teh plan</p>');
    expect(m.text).toBe("Ping @Sam Lee about teh plan");
    const at = m.text.indexOf("@Sam");
    expect(touchesAtomic(m, at, at + 4)).toBe(true);
    expect(touchesAtomic(m, at - 1, at)).toBe(false);
    const teh = m.text.indexOf("teh");
    expect(touchesAtomic(m, teh, teh + 3)).toBe(false);
  });
  it("text segments cover the string exactly once, in order", () => {
    const m = model("Hi<div><br></div><div>a <b>b</b></div><p>c<br>d</p>");
    let pos = 0;
    for (const s of m.segs) {
      expect(s.start).toBe(pos);
      pos = s.end;
      if (s.kind === "text") expect(m.text.slice(s.start, s.end)).toBe(s.node.data.replace(/ /g, " "));
      else expect(m.text.slice(s.start, s.end)).toBe("\n");
    }
    expect(pos).toBe(m.text.length);
  });
});

describe("pointAt / offsetOf", () => {
  const DOCS = [
    "<p>One</p><p>Two words</p><p>Three</p>",
    "Hi Sam,<div><br></div><div>Teh <b>bold</b> line</div><div><br></div><div>End</div>",
    "a<br>b<br><br>c",
    '<p>Ping <span contenteditable="false">@Sam</span> about <i>teh</i> plan</p>',
    "<p>a b</p><p><br></p><p>c</p>",
  ];

  it("round-trips every offset through pointAt -> offsetOf (both biases)", () => {
    for (const html of DOCS) {
      const m = model(html);
      for (let o = 0; o <= m.text.length; o++) {
        for (const bias of ["forward", "backward"] as const) {
          const p = pointAt(m, o, bias);
          expect(offsetOf(m, p.node, p.offset), `${html} @${o} ${bias}`).toBe(o);
        }
      }
    }
  });

  it("offsetOf maps every DOM point of every text node", () => {
    for (const html of DOCS) {
      const m = model(html);
      for (const s of m.segs) {
        if (s.kind !== "text") continue;
        for (let k = 0; k <= s.node.data.length; k++) expect(offsetOf(m, s.node, k)).toBe(s.start + k);
      }
    }
  });

  it("an element point on an empty line maps to that line", () => {
    const m = model("Hi Sam,<div><br></div><div>Body</div>");
    const emptyDiv = root.querySelector("div")!;
    expect(offsetOf(m, emptyDiv, 0)).toBe(8); // "Hi Sam,\n" | "" | "\nBody"
    const p = pointAt(m, 8, "forward");
    expect(p.node).toBe(emptyDiv);
    expect(p.offset).toBe(0);
  });

  it("element points between blocks map to the block boundary", () => {
    const m = model("<p>One</p><p>Two</p>");
    const [p1, p2] = Array.from(root.querySelectorAll("p"));
    expect(offsetOf(m, p1, 1)).toBe(3); // end of "One"
    expect(offsetOf(m, p2, 0)).toBe(4); // start of "Two"
    expect(offsetOf(m, root, 0)).toBe(0);
    expect(offsetOf(m, root, 2)).toBe(7);
  });

  it("offsets at a line end never jump to the next line", () => {
    const m = model("<p>One</p><p><br></p><p>Two</p>");
    const f = pointAt(m, 3, "forward");
    expect(f.node.textContent).toBe("One");
    expect(f.offset).toBe(3);
    const b = pointAt(m, 5, "backward");
    expect(b.node.textContent).toBe("Two");
    expect(b.offset).toBe(0);
  });

  it("returns null for points outside the root", () => {
    const m = model("<p>x</p>");
    const outside = document.createElement("span");
    document.body.appendChild(outside);
    expect(offsetOf(m, outside, 0)).toBeNull();
  });

  it("rangeFor selects exactly the requested text, across inline elements and lines", () => {
    const m = model("<p>Teh <b>bo</b>ld line</p><p>Next one</p>");
    const cases: [number, number][] = [[0, 3], [4, 8], [6, 13], [9, 18], [14, 18]];
    for (const [a, b] of cases) {
      const r = rangeFor(m, a, b);
      const got = buildTextModel(root);
      const s = offsetOf(got, r.startContainer, r.startOffset);
      const e = offsetOf(got, r.endContainer, r.endOffset);
      expect([s, e], `${a}-${b}`).toEqual([a, b]);
    }
  });
});

describe("styleCuts", () => {
  const cuts = (html: string) => { const m = model(html); return styleCuts(m, 0, m.text.length); };
  it("is null for plain paragraphs, whatever they are wrapped in", () => {
    expect(cuts("<p>One</p><p>Two</p>")).toBeNull();
    expect(cuts("<div><span>One</span></div><div><span>Two</span></div>")).toBeNull();
  });
  it("marks where links, bold text and list items start and end", () => {
    expect(cuts("<p>See <a href='/x'>the plan</a> now</p>")).toEqual([4, 12]);
    expect(cuts("<ul><li>One</li><li>Two</li></ul>")).toEqual([3, 4]);
    expect(cuts("<div><span>One </span><span style='font-weight:700'>two</span></div>")).toEqual([4]);
  });
});
