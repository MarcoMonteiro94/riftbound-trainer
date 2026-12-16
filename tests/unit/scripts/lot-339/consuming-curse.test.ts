import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  toTrash,
} from "./helpers";

const curse = def("Consuming Curse");
const sergeant = def("Vanguard Sergeant");
const durable: CardDefinition = {
  id: "durable-unit",
  name: "Durable Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const defs = defsOf(curse, sergeant, durable);

function stage(trashCopies: number, opponentTrashCopies = 0) {
  const game = makeGame(
    {
      p1: {
        hand: [curse.id, ...Array(trashCopies).fill(curse.id)],
      },
      p2: {
        base: [durable.id],
        hand: Array(opponentTrashCopies).fill(curse.id),
      },
    },
    defs,
  );
  const p1Hand = namedIn(game, "p1", "hand", curse.id);
  for (const id of p1Hand.slice(1)) toTrash(game, id, "p1");
  const p2Hand = namedIn(game, "p2", "hand", curse.id);
  for (const id of p2Hand) toTrash(game, id, "p2");
  const [enemy] = namedIn(game, "p2", "base", durable.id) as [CardInstanceId];
  placeAt(game, 0, "p2", [enemy]);
  setPool(game, 2);
  return { game, enemy };
}

describe("Consuming Curse: [Action]. Deal 2 to a unit at a battlefield; +1 Bonus Damage per copy of this spell in your trash.", () => {
  it("is registered with the battlefield target and trash-count damage", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Consuming Curse")).toBe(true);
    expect(CARD_SCRIPTS["Consuming Curse"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield" },
          bind: "target",
        },
        { kind: "if", condition: { kind: "count" } },
      ],
    });
  });

  it("deals 2 with no copy in your trash", () => {
    const { game, enemy } = stage(0);
    game.play(curse.id);
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(2);
  });

  it("deals 2 plus 1 per copy of Consuming Curse in your trash, ignoring the opponent's trash", () => {
    const { game, enemy } = stage(2, 3);
    game.play(curse.id);
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(4);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects a unit outside a battlefield as target", () => {
    const game = makeGame({ p1: { hand: [curse.id] }, p2: { base: [sergeant.id] } }, defs);
    setPool(game, 2);
    expect(rejectionOf(() => game.play(curse.id)).code).toBe("no_legal_targets");
  });
});
