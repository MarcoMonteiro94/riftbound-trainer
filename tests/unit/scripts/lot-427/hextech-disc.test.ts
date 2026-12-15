import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const disc = free("Hextech Disc");
const poro = free("Daring Poro");
const defs = defsOf(disc, poro);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: Game, gear: string, abilityId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId,
  });
}

describe("Hextech Disc: [Empower] — exhaust; Disempower this, 1 Energy, exhaust: play a 3 Might Mech unit token to your base.", () => {
  it("is registered with the exhaust Empower and the disempower ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hextech Disc")).toBe(true);
    expect(CARD_SCRIPTS["Hextech Disc"]!.keywords).toEqual([
      { id: "empower", value: { exhaustSelf: true } },
    ]);
    expect(CARD_SCRIPTS["Hextech Disc"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true, disempowerSelf: true },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
    });
  });

  it("empowers itself, then disempowers and plays a 3 Might Mech token to the base", () => {
    const game = makeGame({ p1: { base: [disc.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", disc.id);
    activate(game, gear!, "kw:empower:0");
    resolveAll(game);
    expect(game.state.cards[gear!]!.empowered).toBe(true);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);

    game.edit((draft) => {
      draft.cards[gear!]!.exhausted = false;
      draft.runePools.p1.energy = 1;
    });
    activate(game, gear!, "disempowerPlayMech");
    resolveAll(game);
    expect(game.state.cards[gear!]!.empowered).toBeFalsy();
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    const [mech] = namedIn(game, "p1", "base", "token:Mech");
    expect(mech).toBeDefined();
    expect(game.state.cards[mech!]).toMatchObject({ token: true, controller: "p1" });
    expect(getMight(game.state, game.defs, mech!, providers)).toBe(3);
  });

  it("cannot use the disempower ability while not Empowered", () => {
    const game = makeGame({ p1: { base: [disc.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", disc.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    const offered = legalIntents(game.state, "p1", game.defs).some(
      (intent) => intent.type === "activateAbility" && intent.abilityId === "disempowerPlayMech",
    );
    expect(offered).toBe(false);
    expect(rejectionOf(() => activate(game, gear!, "disempowerPlayMech")).code).toBe(
      "cannot_pay_cost",
    );
  });

  it("cannot take a second Empower while already Empowered", () => {
    const game = makeGame({ p1: { base: [disc.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", disc.id);
    game.edit((draft) => {
      draft.cards[gear!]!.empowered = true;
    });
    expect(rejectionOf(() => activate(game, gear!, "kw:empower:0")).code).toBe("condition_not_met");
  });
});
