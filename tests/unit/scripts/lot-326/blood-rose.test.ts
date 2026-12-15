import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const rose = free("Blood Rose");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(rose, sergeant, gust);

describe("Blood Rose: When you play a unit, you may pay 1 to gain 1 XP. Spend 3 XP, exhaust: Ready a unit.", () => {
  it("is registered with the trigger and the XP activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blood Rose")).toBe(true);
    expect(CARD_SCRIPTS["Blood Rose"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
        effect: { kind: "payToDo", cost: { energy: 1 } },
      },
      { kind: "activated", cost: { spendXp: 3, exhaustSelf: true } },
    ]);
  });

  it("pays 1 Energy to gain 1 XP when a friendly unit is played", () => {
    const game = makeGame(
      { p1: { base: [rose.id], hand: [sergeant.id], mainDeck: [gust.id, gust.id] } },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.play(sergeant.id);
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.xp).toBe(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("declining leaves the Energy and grants no XP", () => {
    const game = makeGame(
      { p1: { base: [rose.id], hand: [sergeant.id], mainDeck: [gust.id, gust.id] } },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.play(sergeant.id);
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.xp ?? 0).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("spends 3 XP and exhausts itself to ready a chosen unit", () => {
    const game = makeGame({ p1: { base: [rose.id, sergeant.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", rose.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
      draft.cards[unit!]!.exhausted = true;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "spendXpReadyUnit",
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("rejects without 3 XP or when already exhausted", () => {
    const poor = makeGame({ p1: { base: [rose.id, sergeant.id] } }, defs);
    const [gear] = namedIn(poor, "p1", "base", rose.id);
    poor.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    expect(
      rejectionOf(() =>
        poor.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "spendXpReadyUnit",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });

  it("does nothing without Energy and does not trigger for an enemy unit", () => {
    const noEnergy = makeGame(
      { p1: { base: [rose.id], hand: [sergeant.id], mainDeck: [gust.id, gust.id] } },
      defs,
    );
    noEnergy.play(sergeant.id);
    drive(noEnergy, () => {
      throw new Error("Unexpected decision");
    });
    expect(noEnergy.state.players.p1.xp ?? 0).toBe(0);

    const enemyTurn = makeGame(
      {
        p1: { base: [rose.id] },
        p2: { hand: [sergeant.id], mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    enemyTurn.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    enemyTurn.play(sergeant.id, { seat: "p2" });
    drive(enemyTurn, () => {
      throw new Error("Unexpected decision");
    });
    expect(enemyTurn.state.players.p1.xp ?? 0).toBe(0);
  });

  it("rejects the ready ability when already exhausted", () => {
    const game = makeGame({ p1: { base: [rose.id, sergeant.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", rose.id);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
      draft.cards[gear!]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "spendXpReadyUnit",
        }),
      ).code,
    ).toBe("card_exhausted");
  });
});
