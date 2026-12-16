import { describe, expect, it } from "vitest";
import { legalIntents, type IntentInput } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, setPool } from "./helpers";

const legend = free("Teemo - Swift Scout");
const teemo = free("Teemo - Scout");
const poro = free("Daring Poro");
const defs = defsOf(legend, teemo, poro);

function hideStage(options: { universal?: number; energy?: number } = {}) {
  const game = makeGame(
    { p1: { legend: legend.id, hand: [teemo.id], base: [poro.id] }, p2: { hand: [teemo.id] } },
    defs,
  );
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    draft.cards[field]!.controller = "p1";
  });
  setPool(game, options.energy ?? 1);
  game.edit((draft) => {
    draft.runePools.p1.universal = options.universal ?? 0;
  });
  return { game, field };
}

describe("Teemo - Swift Scout: pay [1] to hide instead of [A]; [1], [exhaust]: return a Teemo you own.", () => {
  it("is registered with the alternative Hide cost and the Teemo return ability", () => {
    expect(CARD_SCRIPTS["Teemo - Swift Scout"]!.abilities).toMatchObject([
      {
        id: "cheaperHide",
        kind: "passive",
        effects: [{ op: { kind: "hideCost", alternative: { energy: 1 } } }],
      },
      {
        id: "returnTeemo",
        kind: "activated",
        cost: { energy: 1, exhaustSelf: true },
      },
    ]);
  });

  it("offers paying [1] instead of [A] and hides for 1 Energy", () => {
    const { game, field } = hideStage();
    const card = game.state.players.p1.hand[0]!;
    const hides = legalIntents(game.state, "p1", game.defs).filter(
      (intent): intent is Extract<IntentInput, { type: "hide" }> => intent.type === "hide",
    );
    expect(hides).toEqual([
      { type: "hide", seat: "p1", cardId: card, battlefieldId: field, costChoice: 1 },
    ]);
    game.apply(hides[0]!);
    expect(game.state.battlefields[0]!.facedown).not.toBeNull();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("keeps [A] available when payable and rejects an out-of-range costChoice", () => {
    const { game, field } = hideStage({ universal: 1, energy: 1 });
    const card = game.state.players.p1.hand[0]!;
    const hides = legalIntents(game.state, "p1", game.defs).filter(
      (intent) => intent.type === "hide",
    );
    expect(hides).toHaveLength(2);
    expect(hides[0]).toMatchObject({ costChoice: 0 });
    expect(hides[1]).toMatchObject({ costChoice: 1 });
    expect(
      rejectionOf(() =>
        game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field, costChoice: 2 }),
      ).code,
    ).toBe("invalid_intent");
  });

  it("rejects hiding with the default [A] when only Energy is available", () => {
    const { game, field } = hideStage();
    const card = game.state.players.p1.hand[0]!;
    expect(
      rejectionOf(() =>
        game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field, costChoice: 0 }),
      ).code,
    ).toBe("cannot_pay_cost");
  });

  it("exhausts the legend to return a Teemo you own from the Champion Zone", () => {
    const game = makeGame(
      {
        p1: { legend: legend.id, champion: teemo.id, base: [poro.id], hand: [] },
        p2: { base: [teemo.id] },
      },
      defs,
    );
    const legendId = namedIn(game, "p1", "legendZone", legend.id)[0]!;
    setPool(game, 1);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legendId,
      abilityId: "returnTeemo",
    });
    resolveAll(game);
    expect(game.state.players.p1.championZone).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", teemo.id)).toHaveLength(1);
    expect(game.state.cards[legendId]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("returns a Teemo you own from the board and offers only your Teemos", () => {
    const game = makeGame(
      {
        p1: { legend: legend.id, champion: teemo.id, base: [teemo.id] },
        p2: { base: [teemo.id] },
      },
      defs,
    );
    const legendId = namedIn(game, "p1", "legendZone", legend.id)[0]!;
    const championTeemo = game.state.players.p1.championZone[0]!;
    const ownTeemo = namedIn(game, "p1", "base", teemo.id)[0]!;
    const enemyTeemo = namedIn(game, "p2", "base", teemo.id)[0]!;
    setPool(game, 1);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legendId,
      abilityId: "returnTeemo",
    });
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect([...(decision.options as readonly string[])].sort()).toEqual(
      [championTeemo, ownTeemo].sort(),
    );
    expect(decision.options).not.toContain(enemyTeemo);
    game.decide([ownTeemo]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", teemo.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", teemo.id)).toHaveLength(0);
  });

  it("rejects the ability when the only Teemo is an opponent's", () => {
    const none = makeGame(
      { p1: { legend: legend.id, base: [poro.id] }, p2: { base: [teemo.id] } },
      defs,
    );
    const noneLegend = namedIn(none, "p1", "legendZone", legend.id)[0]!;
    setPool(none, 1);
    expect(
      rejectionOf(() =>
        none.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: noneLegend,
          abilityId: "returnTeemo",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
