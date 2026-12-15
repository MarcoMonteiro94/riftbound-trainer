import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const rengar = free("Rengar - Unseen");
const defs = defsOf(rengar);
const providers = DEFAULT_RULES.effectProviders;

describe("Rengar - Unseen: [Accelerate]. [Assault 2]. [Deflect]. [Ganking].", () => {
  it("is registered with all four keywords", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rengar - Unseen")).toBe(true);
    expect(CARD_SCRIPTS["Rengar - Unseen"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "assault", value: 2 },
      { id: "deflect" },
      { id: "ganking" },
    ]);
  });

  it("has the keywords on the board", () => {
    const game = makeGame({ p1: { hand: [rengar.id] } }, defs);
    game.play(rengar.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", rengar.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual(
      expect.arrayContaining([
        { id: "assault", value: 2 },
        { id: "deflect", value: 1 },
        { id: "ganking" },
      ]),
    );
  });

  it("pays Accelerate [1][fury] to enter ready", () => {
    const game = makeGame({ p1: { hand: [rengar.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    game.play(rengar.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", rengar.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("declining Accelerate leaves it exhausted and keeps the cost unspent", () => {
    const game = makeGame({ p1: { hand: [rengar.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    game.play(rengar.id);
    settle(game);
    game.decide(false);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", rengar.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.fury).toBe(1);
  });
});
