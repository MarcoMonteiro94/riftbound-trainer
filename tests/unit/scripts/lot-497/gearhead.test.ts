import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, mightOf, namedIn } from "./helpers";

const gearhead = free("Gearhead");
const gear: CardDefinition = {
  id: "test-gear",
  name: "Test Gear",
  type: "gear",
  domains: ["mind"],
  energyCost: 1,
  powerCost: [],
  tags: ["Equipment"],
  mightBonus: 2,
};
const otherGear: CardDefinition = {
  ...gear,
  id: "test-gear-small",
  name: "Test Gear Small",
  mightBonus: 1,
};
const plainUnit: CardDefinition = {
  id: "plain-unit",
  name: "Plain Unit",
  type: "unit",
  domains: ["mind"],
  energyCost: 2,
  powerCost: [],
  might: 3,
  tags: [],
};
const defs = defsOf(gearhead, gear, otherGear, plainUnit);

function attach(
  game: ReturnType<typeof makeGame>,
  unitId: CardInstanceId,
  gearIds: readonly CardInstanceId[],
) {
  game.edit((draft) => {
    for (const gearId of gearIds) {
      draft.cards[gearId]!.attachedTo = unitId;
      (draft.cards[unitId]!.attachments ??= []).push(gearId);
    }
  });
}

describe("Gearhead: [Accelerate]. Each Equipment attached to me gives double its base Might bonus.", () => {
  it("is registered with Accelerate and the passive that adds the attached Might bonuses again", () => {
    expect(CARD_SCRIPTS["Gearhead"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Gearhead"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: { attachmentMightOf: "self" } },
        },
      ],
    });
  });

  it("doubles the base Might bonus of each Equipment attached to Gearhead only", () => {
    const game = makeGame(
      {
        p1: { base: [gearhead.id, plainUnit.id, gear.id, otherGear.id] },
      },
      defs,
    );
    const [geared] = namedIn(game, "p1", "base", gearhead.id);
    const [plain] = namedIn(game, "p1", "base", plainUnit.id);
    const [g1] = namedIn(game, "p1", "base", gear.id);
    const [g2] = namedIn(game, "p1", "base", otherGear.id);
    expect(mightOf(game, geared!)).toBe(3);
    expect(mightOf(game, plain!)).toBe(3);

    attach(game, geared!, [g1!]);
    expect(mightOf(game, geared!)).toBe(3 + 2 + 2);

    attach(game, geared!, [g2!]);
    expect(mightOf(game, geared!)).toBe(3 + (2 + 1) * 2);

    // Another unit gets only the printed bonus, not the double.
    game.edit((draft) => {
      draft.cards[g1!]!.attachedTo = plain!;
      draft.cards[plain!]!.attachments = [g1!];
      draft.cards[geared!]!.attachments = [g2!];
    });
    expect(mightOf(game, geared!)).toBe(3 + 1 + 1);
    expect(mightOf(game, plain!)).toBe(3 + 2);
  });
});
