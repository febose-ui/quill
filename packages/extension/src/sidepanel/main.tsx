// Quill side panel entry. Bound to ?tabId= when given (tests, deep links),
// otherwise to the active tab of the window the panel lives in.
import { render } from "preact";
import "../shared/theme.css";
import "../shared/pages.css";
import "./sidepanel.css";
import { followTheme } from "../shared/theme";
import { createPanelConnection, pinnedTabFromSearch } from "./connection";
import { App } from "./App";

void followTheme();
const connection = createPanelConnection({ pinnedTabId: pinnedTabFromSearch(location.search) });
render(<App connection={connection} />, document.getElementById("app")!);
