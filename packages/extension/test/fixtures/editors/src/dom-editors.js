// Library-free editors whose model IS the DOM, the way Gmail, Slack/LinkedIn
// (Quill.js-style <p> per line) and Notion (one contenteditable per block) behave.
// The model text is re-derived from the DOM on every mutation, exactly as those
// apps do (MutationObserver / input listeners).
import { publish, ready } from "./common.js";

const nbsp = (s) => s.replace(/ /g, " ");
const lineText = (el) => nbsp(el.innerText ?? "").replace(/\n$/, "");

const models = {
  // Gmail: first line may be a bare text node, then one <div> per line, <div><br></div> for empty lines.
  // (innerText is no oracle here: it renders <div><br></div> as two line breaks.)
  gmail: (ed) => {
    const lines = [];
    let cur = null;
    for (const n of ed.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) cur = (cur ?? "") + n.data;
      else if (n.nodeName === "BR") { lines.push(cur ?? ""); cur = null; }
      else if (n.nodeType === Node.ELEMENT_NODE) {
        if (cur !== null) { lines.push(cur); cur = null; }
        lines.push(lineText(n));
      }
    }
    if (cur !== null) lines.push(cur);
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return nbsp(lines.join("\n"));
  },
  // Quill.js / Slack / LinkedIn: one <p> per line, <p><br></p> for empty lines.
  paragraphs: (ed) => Array.from(ed.children).map(lineText).join("\n"),
  // Notion: the page is a list of blocks, each its own editing host.
  blocks: (page) => Array.from(page.querySelectorAll("[data-block-id] [contenteditable=true]")).map(lineText).join("\n"),
};

const kind = document.body.dataset.model;
const root = document.getElementById(kind === "blocks" ? "page" : "editor");
const update = () => publish(models[kind](root));
new MutationObserver(update).observe(root, { subtree: true, childList: true, characterData: true });
root.addEventListener("input", update);
update();
ready({ editor: kind === "blocks" ? '[data-block-id="b2"] [contenteditable=true]' : "#editor", lib: kind });
