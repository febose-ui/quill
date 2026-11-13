import "../shared/theme.css";
import "../shared/pages.css";
import "../popup/common.css";
import "./options.css";
import { render } from "preact";
import { followTheme } from "../shared/theme";
import { Options } from "./Options";

// Apply the stored theme before the first paint so dark mode never flashes light.
void followTheme().finally(() => render(<Options />, document.getElementById("app")!));
