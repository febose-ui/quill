// ProseMirror (schema-basic + history + baseKeymap): the ChatGPT / Notion-style
// editor. The doc lives in EditorState; DOM edits are read back by the DOMObserver.
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { schema } from "prosemirror-schema-basic";
import { history, undo, redo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { baseKeymap } from "prosemirror-commands";
import { LINES, publish, ready } from "./common.js";

const modelText = (doc) => {
  const out = [];
  doc.forEach((block) => out.push(block.textBetween(0, block.content.size, "\n", "\n")));
  return out.join("\n");
};

const doc = schema.node("doc", null, LINES.map((l) => schema.node("paragraph", null, [schema.text(l)])));
const view = new EditorView(document.getElementById("mount"), {
  state: EditorState.create({
    doc,
    plugins: [history(), keymap({ "Mod-z": undo, "Mod-y": redo, "Shift-Mod-z": redo }), keymap(baseKeymap)],
  }),
  attributes: { id: "editor", spellcheck: "false" },
  dispatchTransaction(tr) {
    view.updateState(view.state.apply(tr));
    publish(modelText(view.state.doc));
  },
});
publish(modelText(view.state.doc));
window.__pm = view;
ready({ editor: "#editor", lib: "prosemirror" });
