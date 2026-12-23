/** #1405: Teemo - Strategist joining a combat from Hidden still defends, so he still triggers. */

import { describe, expect, it } from "vitest";
import { attack, defsOf, free, makeGame, namedIn, placeAt } from "./helpers";
import { driveWith } from "../lot-337/helpers";

const strategist = free("Teemo - Strategist");
const hidden = free("Teemo - Scout");
const attacker = free("Vanguard Sergeant");
const poro = free("Daring Poro");

describe("Teemo - Strategist", () => {
  it("deals the damage when played from Hidden while his battlefield is attacked", () => {
    const game = makeGame(
      {
        p1: { base: [attacker.id] },
        p2: {
          hand: [strategist.id],
          base: [poro.id],
          mainDeck: [hidden.id, hidden.id, poro.id, poro.id, poro.id, poro.id],
        },
      },
      defsOf(strategist, hidden, attacker, poro),
    );
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [poroId!]);
    const field = game.state.battlefields[0]!.card;
    // p2 hid Teemo there on an earlier turn.
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.runePools.p2.universal = 1;
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "hide",
      seat: "p2",
      cardId: namedIn(game, "p2", "hand", strategist.id)[0]!,
      battlefieldId: field,
    });
    const facedown = game.state.battlefields[0]!.facedown!;
    game.edit((draft) => {
      draft.turn.turnPlayer = "p1";
      draft.turn.number = 3;
      draft.chain.priority = "p1";
    });
    attack(game, [attackerId!], 0);
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({
      type: "playCard",
      seat: "p2",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options;
      if (decision.kind === "chooseObjects") return [attackerId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[attackerId!]!.damage).toBe(2);
  });
});
