import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const minah = free("Minah Swiftfoot");
const gust = free("Gust");
const defs = defsOf(minah, gust);

function staged() {
  return makeGame(
    {
      p1: {
        base: [minah.id],
        hand: [gust.id, gust.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        hand: [gust.id, gust.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
}

function moveToBattlefield(game: Game) {
  const unit = namedIn(game, "p1", "base", minah.id)[0]!;
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  settle(game);
  return unit;
}

describe("Minah Swiftfoot: When I move to a battlefield, choose one — Each player discards 1 / Each player draws 1.", () => {
  it("is registered with the move-to-battlefield trigger and the two modes", () => {
    expect(CARD_SCRIPTS["Minah Swiftfoot"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        destination: { type: "battlefield" },
      },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "eachPlayer", step: { kind: "discard", who: "you", amount: 1 } },
          { kind: "eachPlayer", step: { kind: "draw", who: "you", amount: 1 } },
        ],
      },
    });
  });

  it("mode 1: each player discards 1, choosing their own card", () => {
    const game = staged();
    moveToBattlefield(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseMode",
      seat: "p1",
      options: ["0", "1"],
    });
    game.decide(["0"]);
    settle(game);
    for (const seat of ["p1", "p2"] as const) {
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat });
      const options = optionsOf(game);
      expect(options).toHaveLength(2);
      expect(options.every((id) => game.state.players[seat].hand.includes(id))).toBe(true);
      game.decide([options[0]!]);
      settle(game);
    }
    resolveAll(game);
    for (const seat of ["p1", "p2"] as const) {
      expect(namedIn(game, seat, "hand", gust.id)).toHaveLength(1);
      expect(namedIn(game, seat, "trash", gust.id)).toHaveLength(1);
      expect(game.state.players[seat].mainDeck).toHaveLength(6);
    }
  });

  it("mode 2: each player draws 1", () => {
    const game = staged();
    moveToBattlefield(game);
    game.decide(["1"]);
    resolveAll(game);
    for (const seat of ["p1", "p2"] as const) {
      expect(namedIn(game, seat, "hand", gust.id)).toHaveLength(3);
      expect(game.state.players[seat].mainDeck).toHaveLength(5);
      expect(namedIn(game, seat, "trash", gust.id)).toHaveLength(0);
    }
  });

  it("does not trigger when Minah moves to her Base", () => {
    const game = staged();
    const unit = moveToBattlefield(game);
    game.decide(["1"]);
    resolveAll(game);
    for (let guard = 0; guard < 10 && game.state.showdown !== null; guard += 1) {
      game.apply({ type: "passFocus", seat: game.state.showdown.focus! });
      settle(game);
      resolveAll(game);
    }
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "base", seat: "p1" },
    });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", minah.id)).toEqual([unit]);
  });
});
