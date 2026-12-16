import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const twirler = free("Blade Twirler");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(twirler, sergeant, gust);

function staged() {
  return makeGame(
    {
      p1: {
        base: [twirler.id, sergeant.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
}

function move(
  game: Game,
  unitId: string,
  to: { kind: "battlefield"; id: string } | { kind: "base"; seat: "p1" },
) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unitId as never],
    destination: to,
  });
  settle(game);
}

/** Ends the non-Combat Showdown a Move to an uncontrolled battlefield opens. */
function endShowdown(game: Game) {
  for (let guard = 0; guard < 10 && game.state.showdown !== null; guard += 1) {
    const focus = game.state.showdown.focus!;
    game.apply({ type: "passFocus", seat: focus });
    settle(game);
    resolveAll(game);
  }
}

describe("Blade Twirler: The first time I move each turn, choose a player. They [Burn 1].", () => {
  it("is registered with a per-turn limit on the move trigger and the chosen player's burn", () => {
    expect(CARD_SCRIPTS["Blade Twirler"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any" },
          { kind: "burn", who: { boundPlayer: { bound: "chosen" } }, amount: 1 },
        ],
      },
    });
  });

  it("chooses a player and they burn 1 the first time Blade Twirler moves, not on another unit's move", () => {
    const game = staged();
    const other = namedIn(game, "p1", "base", sergeant.id)[0]!;
    const blade = namedIn(game, "p1", "base", twirler.id)[0]!;
    const p2Top = game.state.players.p2.mainDeck[0]!;
    // Another friendly unit moves first: that must not use up Blade Twirler's first move.
    move(game, other, { kind: "battlefield", id: field(game, 0).card });
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    endShowdown(game);

    move(game, blade, { kind: "battlefield", id: field(game, 1).card });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "choosePlayer",
      seat: "p1",
      options: ["p1", "p2"],
    });
    game.decide("p2");
    resolveAll(game);
    expect(game.state.players.p2.trash).toHaveLength(1);
    expect(game.state.cards[game.state.players.p2.trash[0]!]!.defId).toBe(gust.id);
    expect(game.state.players.p2.mainDeck).toHaveLength(5);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
    expect(game.state.cards[p2Top]).toBeUndefined();
  });

  it("does not trigger on Blade Twirler's second move in the same turn", () => {
    const game = staged();
    const blade = namedIn(game, "p1", "base", twirler.id)[0]!;
    move(game, blade, { kind: "battlefield", id: field(game, 0).card });
    game.decide("p1");
    resolveAll(game);
    expect(game.state.players.p1.trash).toHaveLength(1);
    endShowdown(game);
    game.edit((draft) => {
      draft.cards[blade]!.exhausted = false;
    });
    move(game, blade, { kind: "base", seat: "p1" });
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.players.p1.trash).toHaveLength(1);
    expect(game.state.players.p2.trash).toHaveLength(0);
  });

  it("triggers again on the next turn", () => {
    const game = staged();
    const blade = namedIn(game, "p1", "base", twirler.id)[0]!;
    move(game, blade, { kind: "battlefield", id: field(game, 0).card });
    game.decide("p2");
    resolveAll(game);
    expect(game.state.players.p2.trash).toHaveLength(1);
    endShowdown(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    game.edit((draft) => {
      draft.cards[blade]!.exhausted = false;
    });
    move(game, blade, { kind: "base", seat: "p1" });
    expect(game.state.pendingDecision).toMatchObject({ kind: "choosePlayer", seat: "p1" });
    game.decide("p2");
    resolveAll(game);
    expect(game.state.players.p2.trash).toHaveLength(2);
  });
});
