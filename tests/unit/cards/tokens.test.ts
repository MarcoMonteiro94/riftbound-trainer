import { expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";

it("defines every named token referenced in the catalog except Reflection, which requires copying", () => {
  const references = new Map<string, string>();
  for (const { rulesText } of getCardCatalog()) {
    for (const line of rulesText) {
      const mentions = line.matchAll(
        /\b([A-Z][a-z]+(?: [A-Z][a-z]+)*) (unit|gear|battlefield) tokens?\b/g,
      );
      for (const [, name, type] of mentions) references.set(name!, type!);
    }
  }
  expect([...references.keys()].sort()).toEqual([
    "Baron Pit",
    "Bird",
    "Brush",
    "Gold",
    "Mech",
    "Recruit",
    "Reflection",
    "Sand Soldier",
    "Shadow Clone",
    "Sprite",
    "Tentacle",
  ]);
  const byName = new Map(Object.values(TOKEN_DEFINITIONS).map((def) => [def.name, def]));
  for (const [name, type] of references) {
    if (name === "Reflection") continue;
    expect(byName.get(name), `Missing or incorrect definition for ${name}`).toMatchObject({ type });
  }
});
