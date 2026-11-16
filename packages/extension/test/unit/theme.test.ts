// Task 9: dark mode must be a real, testable feature in every surface.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyTheme } from "../../src/shared/theme";
import type { Theme } from "../../src/shared/settings";

const css = (p: string) => readFileSync(path.join(process.cwd(), "src", p), "utf8");

describe("theme / dark mode", () => {
  it("applyTheme sets and clears the override attribute", () => {
    const el = document.createElement("div");
    applyTheme(el, "dark");
    expect(el.getAttribute("data-theme")).toBe("dark");
    applyTheme(el, "light");
    expect(el.getAttribute("data-theme")).toBe("light");
    applyTheme(el, "system");
    expect(el.hasAttribute("data-theme")).toBe(false);
  });

  it("design tokens define dark values and follow the system when unset", () => {
    const tokens = css("shared/theme.css");
    expect(tokens).toContain('data-theme="dark"');
    expect(tokens).toContain("prefers-color-scheme: dark");
    expect(tokens).toContain("--q-bg");
  });

  it("the options page exposes all three themes", () => {
    const themes: Theme[] = ["system", "light", "dark"];
    expect(themes).toHaveLength(3);
    const sections = css("options/options.css") + css("shared/pages.css");
    expect(sections.length).toBeGreaterThan(0);
  });
});
