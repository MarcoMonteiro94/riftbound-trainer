import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  cast,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  resolveAll,
  rejectionOf,
} from "./helpers";

const comet = free("Falling Comet");
const sergeant = free("Vanguard Sergeant");
const watcher = free("Thousand-Tailed Watcher");
const defs = defsOf(comet, sergeant, watcher, def("Mind Rune"));

describe("Falling Comet: [Action]. Deal 6 to a unit at a battlefield.", () => {
  it("is registered with the printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Falling Comet")).toBe(true);
    expect(def("Falling Comet").keywords).toEqual([{ id: "action" }]);
  });

  it("deals 6 to a unit at a battlefield and kills a 4 Might unit in the Cleanup", () => {
    const game = makeGame({ p1: { hand: [comet.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    cast(game, comet.id, [[enemy!]]);
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
  });

  it("deals exactly 6: a 7 Might unit survives with 6 damage", () => {
    const game = makeGame({ p1: { hand: [comet.id] }, p2: { base: [watcher.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", watcher.id);
    placeAt(game, 0, "p2", [enemy!]);
    cast(game, comet.id, [[enemy!]]);
    expect(game.state.cards[enemy!]!.damage).toBe(6);
  });

  it("targets only units at battlefields and rejects a play with none", () => {
    const game = makeGame(
      {
        p1: { hand: [comet.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, watcher.id] },
      },
      defs,
    );
    const [inBase] = namedIn(game, "p2", "base", watcher.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(comet.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(namedIn(game, "p2", "base", watcher.id)).toEqual([inBase]);

    const none = makeGame({ p1: { hand: [comet.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => none.play(comet.id)).code).toBe("no_legal_targets");
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [comet.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(comet.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});
