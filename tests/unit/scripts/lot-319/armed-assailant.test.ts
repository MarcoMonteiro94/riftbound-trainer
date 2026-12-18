import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, defsOf, free, makeGame, namedIn, resolveAll, rune, settle } from "./helpers";

const assailant = free("Armed Assailant");
const sword = free("Long Sword");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(assailant, sword, sergeant, rune);

describe("Armed Assailant: [Accelerate]. [Weaponmaster].", () => {
  it("is registered with Accelerate and Weaponmaster", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Armed Assailant")).toBe(true);
    expect(CARD_SCRIPTS["Armed Assailant"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "weaponmaster" },
    ]);
  });

  it("enters ready only when Accelerate is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame(
        { p1: { hand: [assailant.id], runes: Array<string>(2).fill(rune.id) } },
        defs,
      );
      game.play(assailant.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      const [unit] = namedIn(game, "p1", "base", assailant.id);
      return game.state.cards[unit!]!.exhausted;
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it("Weaponmaster moves an attached Equipment to it and reduces its Equip cost by one Power", () => {
    const game = makeGame(
      {
        p1: {
          hand: [sword.id, assailant.id],
          base: [sergeant.id],
        },
      },
      defs,
    );
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.play(sword.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.play(assailant.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([gear!]);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", assailant.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.cards[target!]!.attachments).toBeUndefined();
    // Long Sword is Equip [fury]: Weaponmaster reduces the single Power to 0 (821.1.c).
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(1);
  });
});
