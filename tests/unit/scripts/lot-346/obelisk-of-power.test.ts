import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const obelisk = free("Obelisk of Power");
const rune = def("Fury Rune");
const gust = free("Gust");
const defs = defsOf(obelisk, rune, gust);

function staged() {
  const game = makeGame(
    {
      p1: {
        runeDeck: Array<string>(8).fill(rune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: {
        runeDeck: Array<string>(8).fill(rune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Obelisk of Power", null);
  return game;
}

function finishTurn(game: Game, seat: "p1" | "p2") {
  game.apply({ type: "endTurn", seat });
  settle(game);
  resolveAll(game);
}

const runes = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", rune.id);

describe("Obelisk of Power: At the start of each player's first Beginning Phase, that player channels 1 rune.", () => {
  it("is registered with the phaseStarted beginning trigger, eventPlayerTurn 1 and eventPlayer actor", () => {
    expect(CARD_SCRIPTS["Obelisk of Power"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: {
        kind: "if",
        condition: { kind: "eventPlayerTurn", compare: { op: "eq", value: 1 } },
        then: { kind: "channel", amount: 1 },
      },
    });
  });

  it("channels 1 extra rune only at each player's first Beginning Phase", () => {
    const game = staged();
    // p1's first Beginning Phase already passed in the fixture; p2's is next.
    finishTurn(game, "p1");
    // p2's first turn: 1 from the Obelisk + 2 from the Channel Phase + 1 (second player) = 4.
    expect(runes(game, "p2")).toHaveLength(4);
    expect(runes(game, "p1")).toHaveLength(0);
    // p1's second turn: no Obelisk trigger, only the 2 Channel Phase runes.
    finishTurn(game, "p2");
    expect(runes(game, "p1")).toHaveLength(2);
    expect(runes(game, "p2")).toHaveLength(4);
    // p2's second turn: no Obelisk trigger, only the 2 Channel Phase runes.
    finishTurn(game, "p1");
    expect(runes(game, "p2")).toHaveLength(6);
  });

  it("channels for the player whose first Beginning Phase it is, not the battlefield's controller", () => {
    const game = staged();
    game.edit((draft) => {
      draft.turn.turnsStarted.p1 = 0;
      draft.turn.turnsStarted.p2 = 1;
    });
    finishTurn(game, "p1");
    finishTurn(game, "p2");
    // p1's first Beginning Phase now: 1 from the Obelisk + 2 Channel Phase runes.
    expect(runes(game, "p1")).toHaveLength(3);
    expect(runes(game, "p2")).toHaveLength(2);
  });
});
