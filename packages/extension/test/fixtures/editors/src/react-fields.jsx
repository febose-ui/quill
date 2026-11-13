// React 18 controlled <textarea> and <input>: the value lives in React state and
// is re-rendered from it, so a change React never saw is reverted on the next render.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LINES, publish, ready } from "./common.js";

function Fields({ kind }) {
  const [value, setValue] = useState(kind === "input" ? LINES[1] : LINES.join("\n"));
  const [renders, setRenders] = useState(0);
  useEffect(() => { publish(value); }, [value]);
  // A second, unrelated state update forces re-renders, which is when an
  // un-tracked DOM edit would be reverted by React.
  useEffect(() => { const t = setInterval(() => setRenders((n) => n + 1), 250); return () => clearInterval(t); }, []);
  const common = {
    id: "editor",
    value,
    onChange: (e) => setValue(e.target.value),
    "data-renders": renders,
    style: { width: 620, font: "16px/1.5 Arial, sans-serif", padding: 8, border: "1px solid #999" },
  };
  return kind === "input" ? <input type="text" {...common} /> : <textarea rows={8} {...common} />;
}

const kind = document.body.dataset.field === "input" ? "input" : "textarea";
createRoot(document.getElementById("app")).render(<Fields kind={kind} />);
const wait = () => (document.getElementById("editor") ? ready({ editor: "#editor", lib: `react-${kind}` }) : requestAnimationFrame(wait));
wait();
