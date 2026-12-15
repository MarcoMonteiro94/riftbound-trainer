import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const nasus = free("Nasus - Guardian of Knowledge");
const vengeance = free("Vengeance");
const poro = free("Daring Poro");
const rune = free("Fury Rune");
const defs = defsOf(nasus, vengeance, poro, rune);

const channeledRunes = (game: ReturnType<typeof makeGame>) =>
  namedIn(game, "p1", "base", rune.id).filter((id) => game.state.cards[id]!.exhausted);

describe("Nasus - Guardian of Knowledge: Once each turn, when an enemy unit here dies, channel 1 rune exhausted.", () => {
  it("is registered with the once-per-turn enemy-death-here trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Nasus - Guardian of Knowledge")).toBe(true);
    expect(CARD_SCRIPTS["Nasus - Guardian of Knowledge"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "enemy", location: "here" },
      },
      effect: { kind: "channel", amount: 1, exhausted: true },
    });
  });

  it("channels 1 exhausted rune the first time an enemy unit dies here each turn", () => {
    const game = makeGame(
      {
        p1: { base: [nasus.id], hand: [vengeance.id, vengeance.id], runeDeck: [rune.id, rune.id] },
        p2: { base: [poro.id, poro.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", nasus.id);
    const enemies = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [mine!, ...enemies]);

    game.play(vengeance.id);
    game.decide([enemies[0]!]);
    resolveAll(game);
    expect(channeledRunes(game)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);

    game.play(vengeance.id);
    game.decide([enemies[1]!]);
    resolveAll(game);
    expect(channeledRunes(game)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
  });

  it("does not trigger when the enemy dies elsewhere or a friendly unit here dies", () => {
    const elsewhere = makeGame(
      {
        p1: { base: [nasus.id], hand: [vengeance.id], runeDeck: [rune.id, rune.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [mineAtHome] = namedIn(elsewhere, "p1", "base", nasus.id);
    const [enemyAway] = namedIn(elsewhere, "p2", "base", poro.id);
    placeAt(elsewhere, 1, "p1", [mineAtHome!]);
    placeAt(elsewhere, 0, "p2", [enemyAway!]);
    elsewhere.play(vengeance.id);
    elsewhere.decide([enemyAway!]);
    resolveAll(elsewhere);
    expect(channeledRunes(elsewhere)).toHaveLength(0);

    const friendly = makeGame(
      {
        p1: { base: [nasus.id, poro.id], hand: [vengeance.id], runeDeck: [rune.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [mine] = namedIn(friendly, "p1", "base", nasus.id);
    const [ally] = namedIn(friendly, "p1", "base", poro.id);
    placeAt(friendly, 0, "p1", [mine!, ally!]);
    friendly.play(vengeance.id);
    friendly.decide([ally!]);
    resolveAll(friendly);
    expect(channeledRunes(friendly)).toHaveLength(0);
  });
});
