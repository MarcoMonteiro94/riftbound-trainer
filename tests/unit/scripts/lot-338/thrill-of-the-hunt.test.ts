import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { def, defsOf, driveWith, free, makeGame, namedIn, rejectionOf, settle } from "./helpers";

const spell = free("Thrill of the Hunt");
const poro = def("Daring Poro");
const defs = defsOf(spell, poro);

describe("Thrill of the Hunt: [Reaction]. Banish a friendly unit, then its owner plays it to any battlefield ignoring its cost", () => {
  it("banishes the friendly unit and its owner plays it to a chosen battlefield, even an enemy-controlled one", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [poro.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [friend] = namedIn(game, "p1", "base", poro.id);
    const target = game.state.battlefields[1]!.card;
    game.edit((draft) => {
      draft.battlefields[1]!.controller = "p2";
      draft.cards[target]!.controller = "p2";
    });
    game.play(spell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        expect(options).toContain(target);
        return [target];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const [played] = game.state.battlefields[1]!.units.filter(
      (id) => game.state.cards[id]?.defId === poro.id,
    );
    expect(played).toBeDefined();
    expect(played).not.toBe(friend);
    expect(game.state.cards[played!]!.controller).toBe("p1");
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(0);
  });

  it("rejects the play with no friendly unit", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
    settle(game);
  });
});
