import { describe, expect, it } from "vitest";
import { HELDOUT_V2 } from "../evals/heldout-v2/index.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import { isForeignLine } from "../src/utils/foreign-text.js";
import { findProtectedSpans } from "../src/utils/protected-spans.js";

describe("isForeignLine", () => {
  it.each([
    "Ontem fui ao mercado com a minha irmã e comprámos fruta fresca.",
    "Bom dia, tudo bem com você?",
    "Ayer fui al mercado con mi hermana y compramos fruta fresca.",
    "Hier je suis allé au marché avec ma sœur et nous avons acheté des fruits.",
    "Gestern bin ich mit meiner Schwester auf den Markt gegangen.",
    "Ieri sono andato al mercato con mia sorella e abbiamo comprato della frutta.",
    "Gisteren ben ik met mijn zus naar de markt gegaan.",
  ])("recognises %s", (line) => expect(isForeignLine(line)).toBe(true));

  it.each([
    "We ate pastéis de nata and bacalhau à Brás in Belém.",
    "i has went to teh shoping centr with my frends an we buyed alot of cloths.",
    "She studied at the Universidade de Lisboa and the École des Beaux-Arts.",
    "Vincent van der Berg met Maria da Silva in Rio de Janeiro.",
    "Der Spiegel and Le Monde reported the story.",
    "Thanks!",
    "",
  ])("keeps checking %s", (line) => expect(isForeignLine(line)).toBe(false));

  it("treats no evaluation sentence as foreign", () => {
    expect(HELDOUT_V2.filter((item) => isForeignLine(item.text))).toEqual([]);
  });
});

it("skips only the foreign line of a mixed document", () => {
  const text = "Olá, eu nao sei onde ela está, mas dont preocupes.\n\nShe dont like it.";
  expect(findProtectedSpans(text)).toHaveLength(1);
  expect(runStyleRules({ text }).map((s) => s.start)).toEqual([text.lastIndexOf("dont")]);
});
