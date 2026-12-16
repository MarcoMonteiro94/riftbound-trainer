import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import type { CardDefinition } from "@/lib/sim/engine";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const harpoon = free("Monster Harpoon");
const hidden = free("Teemo - Strategist");
const poro = free("Daring Poro");
const big: CardDefinition = {
  id: "big-unit",
  name: "Big Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 9,
  tags: [],
};
const defs = defsOf(harpoon, hidden, poro, big);

function stage(withFacedown: boolean) {
  const game = makeGame(
    {
      p1: { hand: [harpoon.id, hidden.id], base: [poro.id] },
      p2: { base: [big.id] },
    },
    defs,
  );
  const [target] = namedIn(game, "p2", "base", big.id);
  const [guard] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [guard!, target!]);
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  if (withFacedown) {
    const [card] = namedIn(game, "p1", "hand", hidden.id);
    game.apply({ type: "hide", seat: "p1", cardId: card!, battlefieldId: field });
  }
  game.play(harpoon.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target!];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
  return { game, target: target! };
}

describe("Monster Harpoon: [Action]. Deal 2 to a unit at a battlefield. If you control a facedown card, deal 4 to it instead.", () => {
  it("is registered with the facedown condition and the 4-or-2 deal", () => {
    expect(CARD_SCRIPTS["Monster Harpoon"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", location: "battlefield" }, bind: "target" },
        {
          kind: "if",
          condition: { kind: "count", filter: { zone: "facedown", controller: "friendly" } },
          then: { kind: "deal", amount: 4 },
          else: { kind: "deal", amount: 2 },
        },
      ],
    });
  });

  it("deals 2 without a facedown card", () => {
    const { game, target } = stage(false);
    expect(game.state.cards[target]!.damage).toBe(2);
  });

  it("deals 4 when its controller controls a facedown card", () => {
    const { game, target } = stage(true);
    expect(game.state.cards[target]!.damage).toBe(4);
  });

  it("offers only units at a battlefield, not units in a Base", () => {
    const game = makeGame(
      {
        p1: { hand: [harpoon.id], base: [poro.id], mainDeck: [] },
        p2: { base: [big.id], mainDeck: [] },
      },
      defs,
    );
    expect(rejectionOf(() => game.play(harpoon.id)).code).toBe("no_legal_targets");

    const withField = makeGame(
      {
        p1: { hand: [harpoon.id], base: [poro.id], mainDeck: [] },
        p2: { base: [big.id, big.id], mainDeck: [] },
      },
      defs,
    );
    const [inBase, onField] = namedIn(withField, "p2", "base", big.id);
    placeAt(withField, 0, "p2", [onField!]);
    withField.play(harpoon.id);
    driveWith(withField, () => {
      throw new Error("No decision expected for a single battlefield target");
    });
    resolveAll(withField);
    expect(withField.state.cards[onField!]!.damage).toBe(2);
    expect(withField.state.cards[inBase!]!.damage).toBe(0);
  });
});
