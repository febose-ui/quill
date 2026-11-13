// Lexical rich text + history (Reddit / Meta style). Lexical owns its model and
// handles beforeinput itself; DOM mutations it did not make are reverted.
import { $createParagraphNode, $createTextNode, $getRoot, createEditor } from "lexical";
import { HeadingNode, QuoteNode, registerRichText } from "@lexical/rich-text";
import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { LINES, publish, ready } from "./common.js";

const root = document.getElementById("editor");
const editor = createEditor({ namespace: "quill-fixture", nodes: [HeadingNode, QuoteNode], onError: (e) => { throw e; } });
editor.setRootElement(root);
registerRichText(editor);

const modelText = () => $getRoot().getChildren().map((c) => c.getTextContent()).join("\n");
editor.registerUpdateListener(({ editorState }) => editorState.read(() => publish(modelText())));

editor.update(() => {
  const r = $getRoot();
  r.clear();
  for (const l of LINES) r.append($createParagraphNode().append($createTextNode(l)));
}, {
  discrete: true,
  onUpdate() {
    // History starts after the initial content so undo can't empty the editor.
    registerHistory(editor, createEmptyHistoryState(), 300);
    window.__lexical = editor;
    ready({ editor: "#editor", lib: "lexical" });
  },
});
