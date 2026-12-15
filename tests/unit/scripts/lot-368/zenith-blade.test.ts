import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle, type Game } from "./helpers";

const zenith = free("Zenith Blade");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(zenith, sergeant);

function castZenith(game: Game) {
  game.play(zenith.id);
  settle(game);
}

describe("Zenith Blade: Stun an enemy unit at a battlefield. You may move a friendly unit to that enemy unit's battlefield.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zenith Blade")).toBe(true);
  });

  it("stuns the enemy unit and, if chosen, moves the friendly unit to its battlefield", () => {
    const game = makeGame(
      { p1: { hand: [zenith.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    castZenith(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.battlefields[0]!.units).toContain(mine);
  });

  it("only stuns when the optional Move is declined", () => {
    const game = makeGame(
      { p1: { hand: [zenith.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    castZenith(game);
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(namedIn(game, "p1", "base", sergeant.id)).toEqual([mine]);
  });

  it("still stuns when there is no friendly unit to move", () => {
    const game = makeGame({ p1: { hand: [zenith.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(zenith.id);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("cannot target an enemy unit in a Base", () => {
    const game = makeGame(
      { p1: { hand: [zenith.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    expect(() => game.play(zenith.id)).toThrow(/No legal choice/);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [zenith.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p2", [enemy!]);
      castZenith(game);
      game.decide(true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
