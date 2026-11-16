// Task 7: suggestion card shows a score, before/after, Accept/Dismiss/Never,
// Accept-all for correctness, and Tab=accept / Esc=dismiss.
import { describe, expect, it, vi } from "vitest";
import type { Suggestion } from "../../src/shared/contract";
import { HoverCard, type CardActions } from "../../src/content/inline/card";

const SUG: Suggestion = {
  id: "s1", start: 0, end: 3, original: "teh", replacements: ["the", "the"],
  category: "correctness", title: "Spelling", message: "This word is misspelled in this context.",
  source: "rules",
};

function setup(category: Suggestion["category"] = "correctness") {
  const layer = document.createElement("div");
  document.body.appendChild(layer);
  const actions: CardActions = {
    accept: vi.fn(), dismiss: vi.fn(), neverShow: vi.fn(), acceptAll: vi.fn(),
    addToDictionary: vi.fn(), explain: async () => "because", openPanel: vi.fn(), hoverChange: vi.fn(),
  };
  const card = new HoverCard(layer, actions);
  card.show("f1", { ...SUG, category }, { x: 10, y: 10, w: 30, h: 18 }, { x: 0, y: 0 }, false, false, 87);
  return { card, actions, layer };
}

function key(el: Element, k: string) {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
}

describe("suggestion card", () => {
  it("shows score at the top, a one-line reason and before -> after", () => {
    const { card, layer } = setup();
    expect(layer.querySelector('[data-testid="card-score"]')?.textContent).toBe("Score 87");
    expect(layer.querySelector(".q-card-msg")?.textContent).toContain("misspelled");
    expect(layer.querySelector(".q-orig")?.textContent).toBe("teh");
    expect(layer.querySelector('.q-chip[data-i="0"]')?.textContent).toBe("the");
    expect(layer.querySelectorAll(".q-card-actions [data-act]").length).toBeGreaterThanOrEqual(4);
    card.destroy();
  });

  it("offers Accept all only for the safe correctness category", () => {
    const correct = setup("correctness");
    expect(correct.layer.querySelector('[data-act="accept-all"]')).not.toBeNull();
    correct.card.destroy();

    const clarity = setup("clarity");
    expect(clarity.layer.querySelector('[data-act="accept-all"]')).toBeNull();
    clarity.card.destroy();
  });

  it("accepts on Tab and dismisses on Escape", () => {
    const { card, actions, layer } = setup();
    const btn = layer.querySelector(".q-card-actions button")!;
    key(btn, "Tab");
    expect(actions.accept).toHaveBeenCalledTimes(1);
    key(btn, "Escape");
    expect(actions.dismiss).toHaveBeenCalledTimes(1);
    card.destroy();
  });
});
