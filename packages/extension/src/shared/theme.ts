import type { Theme } from "./settings";
import { getSettings, onSettingsChanged } from "./settings";

/** Apply the user's theme choice to an element (documentElement for pages, the shadow host in pages). */
export function applyTheme(el: HTMLElement, theme: Theme) {
  if (theme === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", theme);
}

/** For extension pages: apply now and follow changes. */
export async function followTheme(el: HTMLElement = document.documentElement) {
  applyTheme(el, (await getSettings()).theme);
  onSettingsChanged((s) => applyTheme(el, s.theme));
}
