import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll } from "./helpers";

const cub = free("Frostcoat Cub");
const sergeant = free("Vanguard Sergeant");
const gear = free("Jagged Cutlass");
const defs = defsOf(cub, sergeant, gear);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: ReturnType<typeof makeGame>, id: string) =>
  getMight(game.state, game.defs, id as never, providers);

describe("Frostcoat Cub: You may pay [mind] as an additional cost to play me. When you play me, if you paid the additional cost, give a unit -2 Might this turn.", () => {
  it("is registered with the optional [mind] cost and the paid -2 Might trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Frostcoat Cub")).toBe(true);
    expect(CARD_SCRIPTS["Frostcoat Cub"]!.additionalCosts).toEqual([
      { id: "mind", optional: true, cost: { power: ["mind"] } },
    ]);
    expect(CARD_SCRIPTS["Frostcoat Cub"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "mind" },
      },
    });
  });

  it("gives a unit -2 Might this turn and only offers units as targets", () => {
    const game = makeGame({ p1: { hand: [cub.id, gear.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [item] = namedIn(game, "p1", "hand", gear.id);
    let moved = item!;
    game.edit((draft) => {
      moved = moveCard(draft, item!, { zone: "base", seat: "p1" });
      draft.runePools.p1.power.mind = 1;
    });
    game.play(cub.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual(
      [enemy!, ...namedIn(game, "p1", "base", cub.id)].sort(),
    );
    expect(optionsOf(game)).not.toContain(moved);
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(2);
    expect(game.state.runePools.p1.power.mind).toBe(0);
  });

  it("does nothing when declined or when no [mind] rune can be paid", () => {
    const declined = makeGame({ p1: { hand: [cub.id] }, p2: { base: [sergeant.id] } }, defs);
    const [target] = namedIn(declined, "p2", "base", sergeant.id);
    declined.edit((draft) => void (draft.runePools.p1.power.mind = 1));
    declined.play(cub.id);
    declined.decide(false);
    resolveAll(declined);
    expect(mightOf(declined, target!)).toBe(4);

    const noMind = makeGame({ p1: { hand: [cub.id] }, p2: { base: [sergeant.id] } }, defs);
    const [untouched] = namedIn(noMind, "p2", "base", sergeant.id);
    noMind.play(cub.id);
    expect(noMind.state.pendingDecision).toBeNull();
    resolveAll(noMind);
    expect(mightOf(noMind, untouched!)).toBe(4);
  });
});
