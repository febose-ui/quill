import "../shared/theme.css";
import "../shared/pages.css";
import "./common.css";
import "./popup.css";
import { render } from "preact";
import { followTheme } from "../shared/theme";
import { Popup } from "./Popup";

// Apply the stored theme before the first paint so dark mode never flashes light.
void followTheme().finally(() => render(<Popup />, document.getElementById("app")!));
