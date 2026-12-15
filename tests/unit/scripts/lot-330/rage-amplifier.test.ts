import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const amplifier = free("Rage Amplifier");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(amplifier, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Rage Amplifier: [Empower] [6][fury]. Your units have +1 Might; if I'm Empowered, they have +2 instead.", () => {
  it("is registered with the Empower cost and both Might passives", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rage Amplifier")).toBe(true);
    expect(CARD_SCRIPTS["Rage Amplifier"]!.keywords).toEqual([
      { id: "empower", value: { energy: 6, power: ["fury"] } },
    ]);
    expect(CARD_SCRIPTS["Rage Amplifier"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
        effects: [{ op: { kind: "modifyMight", amount: 1 } }],
      },
      {
        kind: "passive",
        condition: { kind: "sourceEmpowered" },
        effects: [{ op: { kind: "modifyMight", amount: 2 } }],
      },
    ]);
  });

  it("gives your units +1 Might, and +2 instead while Empowered; enemy units unaffected", () => {
    const game = makeGame(
      { p1: { base: [amplifier.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", amplifier.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(mightOf(game, ally!)).toBe(5);
    expect(mightOf(game, enemy!)).toBe(4);

    game.edit((draft) => {
      draft.runePools.p1.energy = 6;
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[gear!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, ally!)).toBe(6);
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("rejects Empower without its Energy and Fury", () => {
    const game = makeGame({ p1: { base: [amplifier.id, sergeant.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", amplifier.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
