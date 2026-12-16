import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, optionsOf, resolveAll, settle } from "./helpers";

const whirlwind = free("Whirlwind");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const defs = defsOf(whirlwind, unit, gear);

function staged() {
  return makeGame(
    {
      p1: { hand: [whirlwind.id], base: [unit.id, gear.id] },
      p2: { base: [unit.id] },
    },
    defs,
  );
}

describe("Whirlwind: Starting with the next player, each player may return a unit to its owner's hand.", () => {
  it("is registered with eachPlayer order opponent and an optional resolution choice", () => {
    expect(CARD_SCRIPTS["Whirlwind"]!.effect).toMatchObject({
      kind: "eachPlayer",
      order: "opponent",
      step: {
        kind: "sequence",
        steps: [
          { kind: "choose", when: "resolution", count: { upTo: 1 } },
          { kind: "returnToHand" },
        ],
      },
    });
  });

  it("offers units (not gear) to the opponent first, and a decline returns nothing", () => {
    const game = staged();
    const [p1Unit] = namedIn(game, "p1", "base", unit.id);
    const [p1Gear] = namedIn(game, "p1", "base", gear.id);
    const [p2Unit] = namedIn(game, "p2", "base", unit.id);
    game.play(whirlwind.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([p1Unit, p2Unit].sort());
    expect(optionsOf(game)).not.toContain(p1Gear);
    game.decide([]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([p1Unit!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(0);
  });

  it("each player may return any unit to its owner's hand, including the opponent's", () => {
    const game = staged();
    const [p1Unit] = namedIn(game, "p1", "base", unit.id);
    const [p2Unit] = namedIn(game, "p2", "base", unit.id);
    game.play(whirlwind.id);
    settle(game);
    game.decide([p1Unit!]);
    settle(game);
    game.decide([p2Unit!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
  });

  it("asks nobody when there are no units on the board", () => {
    const game = makeGame({ p1: { hand: [whirlwind.id] } }, defs);
    game.play(whirlwind.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(field(game, 0).units).toHaveLength(0);
  });

  it("when the opponent casts it, the caster's opponent (p1) chooses first", () => {
    const game = makeGame(
      { p1: { base: [unit.id] }, p2: { hand: [whirlwind.id], base: [unit.id] } },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    const [p2Unit] = namedIn(game, "p2", "base", unit.id);
    game.play(whirlwind.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    game.decide([p2Unit!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
  });
});
