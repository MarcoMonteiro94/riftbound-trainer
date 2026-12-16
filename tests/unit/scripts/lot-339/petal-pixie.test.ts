import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, mightOf, namedIn, placeAt, toBase } from "./helpers";

const pixie = def("Petal Pixie");
const temporary: CardDefinition = {
  id: "temp-unit",
  name: "Temp Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
  keywords: [{ id: "temporary" }],
};
const plain: CardDefinition = {
  id: "plain-unit",
  name: "Plain Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};
const defs = defsOf(pixie, temporary, plain);

describe("Petal Pixie: +1 Might for each of your Temporary units at my battlefield.", () => {
  it("is registered with the passive Might per Temporary unit here", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Petal Pixie")).toBe(true);
    expect(CARD_SCRIPTS["Petal Pixie"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [{ op: { kind: "modifyMight" }, duration: "whileSourceOnBoard" }],
      },
    ]);
  });

  it("counts only friendly Temporary units at its battlefield, updating as they move", () => {
    const game = makeGame(
      {
        p1: { base: [pixie.id, temporary.id, temporary.id, plain.id] },
        p2: { base: [temporary.id] },
      },
      defs,
    );
    const [pixieId] = namedIn(game, "p1", "base", pixie.id) as [CardInstanceId];
    const [tempA, tempB] = namedIn(game, "p1", "base", temporary.id) as [
      CardInstanceId,
      CardInstanceId,
    ];
    const [enemyTemp] = namedIn(game, "p2", "base", temporary.id) as [CardInstanceId];
    const [plainId] = namedIn(game, "p1", "base", plain.id) as [CardInstanceId];
    placeAt(game, 0, "p1", [pixieId, tempA, tempB, plainId]);
    placeAt(game, 0, "p2", [enemyTemp]);
    expect(mightOf(game, pixieId)).toBe(4);

    toBase(game, tempA);
    expect(mightOf(game, pixieId)).toBe(3);

    toBase(game, pixieId);
    expect(mightOf(game, pixieId)).toBe(2);
  });
});
