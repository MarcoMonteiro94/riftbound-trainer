import { describe, expect, it } from "vitest";
import { becomeField, conquerWith, defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const seat = free("Seat of Power");
const poro = free("Daring Poro");
const defs = defsOf(seat, poro);

function conquerSeat(otherController: "p1" | "p2" | null) {
  const game = makeGame(
    {
      p1: { base: [poro.id, poro.id], mainDeck: Array<string>(5).fill(poro.id) },
      p2: { base: [poro.id], mainDeck: Array<string>(5).fill(poro.id) },
    },
    defs,
  );
  becomeField(game, 0, "Seat of Power", null);
  const other = game.state.battlefields[1]!.card;
  const [holder] =
    otherController === "p1"
      ? namedIn(game, "p1", "base", poro.id).slice(1)
      : namedIn(game, "p2", "base", poro.id);
  game.edit((draft) => {
    draft.battlefields[1]!.controller = otherController;
    if (otherController !== null) {
      draft.cards[other]!.controller = otherController;
      draft.battlefields[1]!.units.push(holder!);
      const side = draft.players[otherController];
      side.base = side.base.filter((id) => id !== holder);
    }
  });
  const [unit] = namedIn(game, "p1", "base", poro.id);
  conquerWith(game, [unit!], 0);
  driveWith(game, (decision) => {
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Seat of Power: when you conquer here, draw 1 for each other battlefield you control", () => {
  it("draws 1 for the other friendly battlefield, not for itself or an enemy one", () => {
    const withOther = conquerSeat("p1");
    expect(withOther.state.players.p1.hand).toHaveLength(1);
    expect(withOther.state.players.p1.mainDeck).toHaveLength(4);

    const alone = conquerSeat(null);
    expect(alone.state.players.p1.hand).toHaveLength(0);
    expect(alone.state.players.p1.mainDeck).toHaveLength(5);

    const enemyOther = conquerSeat("p2");
    expect(enemyOther.state.players.p1.hand).toHaveLength(0);
  });
});
