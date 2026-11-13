// Draft.js (X / Twitter style) on React 18. Draft keeps an immutable
// EditorState; it learns about native edits from beforeinput/input and
// re-renders blocks from its own model.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ContentState, Editor, EditorState } from "draft-js";
import draftCss from "draft-js/dist/Draft.css?inline";
import { LINES, publish, ready } from "./common.js";

const style = document.createElement("style");
style.textContent = draftCss;
document.head.appendChild(style);

function App() {
  const [state, setState] = useState(() => EditorState.createWithContent(ContentState.createFromText(LINES.join("\n"))));
  window.__draft = state;
  useEffect(() => { publish(state.getCurrentContent().getPlainText("\n")); }, [state]);
  return <Editor editorState={state} onChange={setState} placeholder="What is happening?!" spellCheck={false} webDriverTestID="draft-editor" />;
}

createRoot(document.getElementById("app")).render(<App />);
const sel = '[data-testid="draft-editor"]';
const wait = () => (document.querySelector(sel) ? ready({ editor: sel, lib: "draft" }) : requestAnimationFrame(wait));
wait();
