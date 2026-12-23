/** #1405: Portal Rescue: "its owner plays it to their base", not the caster. */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, probe, resolveAll, settle } from "./helpers";

const rescue = free("Portal Rescue");
const poro = free("Daring Poro");

describe("Portal Rescue", () => {
  it("gives a stolen unit back to its owner's base", () => {
    const game = makeGame(
      { p1: { hand: [rescue.id] }, p2: { base: [poro.id] } },
      defsOf(rescue, poro),
    );
    const [stolen] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== stolen);
      draft.players.p1.base.push(stolen!);
      draft.cards[stolen!]!.controller = "p1";
    });
    game.play(rescue.id);
    for (let guard = 0; guard < 5; guard += 1) {
      settle(game);
      const decision = game.state.pendingDecision;
      if (decision === null) break;
      game.decide([(decision.options as string[])[0]!]);
    }
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    const [back] = namedIn(game, "p2", "base", poro.id);
    expect(game.state.cards[back!]!.controller).toBe("p2");
  });
});

describe("Portal Rescue on a token", () => {
  it("banishes it for good without an engine error", () => {
    const maker = probe("Make Recruit", {
      kind: "playToken",
      token: "Recruit",
      count: 1,
      location: "base",
    });
    const game = makeGame(
      { p1: { hand: [maker.def.id, rescue.id] }, p2: {} },
      defsOf(rescue, maker.def),
      [maker.script],
    );
    game.play(maker.def.id);
    resolveAll(game);
    const token = game.state.players.p1.base.find((id) => game.state.cards[id]!.token === true)!;
    game.play(rescue.id);
    if (game.state.pendingDecision !== null) game.decide([token]);
    resolveAll(game);
    expect(game.state.cards[token]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", rescue.id)).toHaveLength(1);
  });
});
