import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const adept = free("Sentinel Adept");
const sword = free("Long Sword");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(adept, sword, sergeant);

describe("Sentinel Adept: [Weaponmaster].", () => {
  it("is registered with Weaponmaster", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sentinel Adept")).toBe(true);
    expect(CARD_SCRIPTS["Sentinel Adept"]!.keywords).toEqual([{ id: "weaponmaster" }]);
  });

  it("moves an attached Equipment to it and reduces its Equip cost by one Power", () => {
    const game = makeGame(
      {
        p1: {
          hand: [sword.id, adept.id],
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
    game.play(adept.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([gear!]);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", adept.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.cards[target!]!.attachments).toBeUndefined();
    // Long Sword is Equip [fury]: Weaponmaster reduces the single Power to 0 (821.1.c).
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(1);
  });

  it("Weaponmaster may decline, leaving the Equipment where it is and paying nothing", () => {
    const game = makeGame({ p1: { hand: [sword.id, adept.id], base: [sergeant.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.play(sword.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.play(adept.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.power.fury).toBe(1);
  });
});
