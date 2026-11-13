// Slate + slate-react + slate-history (Discord style). Slate owns the model,
// handles beforeinput, and re-renders the DOM from editor.children.
import { useMemo } from "react";
import { createRoot } from "react-dom/client";
import { createEditor, Node } from "slate";
import { Editable, Slate, withReact } from "slate-react";
import { withHistory } from "slate-history";
import { LINES, publish, ready } from "./common.js";

const initial = LINES.map((text) => ({ type: "paragraph", children: [{ text }] }));
const modelText = (children) => children.map((n) => Node.string(n)).join("\n");

function App() {
  const editor = useMemo(() => withHistory(withReact(createEditor())), []);
  window.__slate = editor;
  return (
    <Slate editor={editor} initialValue={initial} onChange={(v) => publish(modelText(v))}>
      <Editable id="editor" placeholder="Message #general" spellCheck={false}
        style={{ width: 620, font: "16px/1.5 Arial, sans-serif", padding: 8, border: "1px solid #999", minHeight: 120 }} />
    </Slate>
  );
}

createRoot(document.getElementById("app")).render(<App />);
publish(modelText(initial));
const wait = () => (document.getElementById("editor") ? ready({ editor: "#editor", lib: "slate" }) : requestAnimationFrame(wait));
wait();
