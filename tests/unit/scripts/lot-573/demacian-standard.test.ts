import { describe, expect, it } from "vitest";
import { defsOf, driveAuto, free, makeGame, namedIn, placeAt, unitDef } from "./helpers";
import { resolveAll, settle } from "../lot-317/helpers";

const standard = free("Demacian Standard");
const holder = unitDef("ds-holder", 2);
const gust = free("Gust");
const defs = defsOf(standard, holder, gust);

function hold(accept: boolean) {
  const game = makeGame(
    {
      p1: { base: [holder.id, standard.id], mainDeck: Array<string>(8).fill(gust.id) },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", holder.id);
  const [gear] = namedIn(game, "p1", "base", standard.id);
  placeAt(game, 0, "p1", [unit!]);
  game.edit((draft) => {
    draft.players.p1.base = draft.players.p1.base.filter((id) => id !== gear);
    draft.battlefields[0]!.gear = [gear!];
  });
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  driveAuto(game, accept);
  resolveAll(game);
  return { game };
}

describe("Demacian Standard: When you hold here, you may return this to its owner's hand.", () => {
  it("returns to hand when accepted", () => {
    const { game } = hold(true);
    expect(namedIn(game, "p1", "hand", standard.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.gear).toHaveLength(0);
  });
  it("stays when declined", () => {
    const { game } = hold(false);
    expect(game.state.battlefields[0]!.gear).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", standard.id)).toHaveLength(0);
  });
});
