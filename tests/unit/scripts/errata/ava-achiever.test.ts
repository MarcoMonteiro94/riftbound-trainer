/** #1405: Ava Achiever plays only a unit "here"; a Hidden gear goes to the Base. */

import { describe, expect, it } from "vitest";
import { answer, attack, def, defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const ava = free("Ava Achiever");
const zhonya = def("Zhonya's Hourglass");
const poro = free("Daring Poro");

describe("Ava Achiever", () => {
  it("plays a Hidden gear to the Base, not to the battlefield", () => {
    const game = makeGame(
      { p1: { base: [ava.id], hand: [zhonya.id] }, p2: { base: [poro.id] } },
      defsOf(ava, zhonya, poro),
    );
    const [avaId] = namedIn(game, "p1", "base", ava.id);
    placeAt(game, 0, "p2", namedIn(game, "p2", "base", poro.id));
    game.edit((draft) => void (draft.runePools.p1.power.mind = 1));
    attack(game, [avaId!], 0);
    answer(game, true);
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        expect(decision.kind).toBe("chooseObjects");
        game.decide([(decision.options as string[])[0]!]);
      } else if (game.state.chain.items.length > 0) game.passBoth();
      else break;
    }
    expect(namedIn(game, "p1", "base", zhonya.id)).toHaveLength(1);
  });
});
