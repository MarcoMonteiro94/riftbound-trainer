import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const vi = free("Vi - Hotheaded");
const defs = defsOf(vi);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: ReturnType<typeof makeGame>, id: string) =>
  getMight(game.state, game.defs, id as never, providers);

function activate(game: ReturnType<typeof makeGame>, unit: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: unit as never,
    abilityId: "doubleMight",
  });
}

describe("Vi - Hotheaded: [Deflect]. :rb_energy_2::rb_rune_fury:: Double my Might this turn.", () => {
  it("is registered with Deflect and the activated double ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vi - Hotheaded")).toBe(true);
    expect(CARD_SCRIPTS["Vi - Hotheaded"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Vi - Hotheaded"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { energy: 2, power: ["fury"] },
      effect: { kind: "double", attribute: "might", target: "self", duration: "thisTurn" },
    });
  });

  it("pays 2 Energy and Fury power to double its Might this turn", () => {
    const game = makeGame({ p1: { base: [vi.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", vi.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.fury = 1;
    });
    expect(keywordsOf(game.state, game.defs, unit!, providers).map((kw) => kw.id)).toContain(
      "deflect",
    );
    activate(game, unit!);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(6);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("rejects without the Energy or Fury power", () => {
    const game = makeGame({ p1: { base: [vi.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", vi.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
