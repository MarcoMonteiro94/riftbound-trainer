import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  makeGame,
  mightOf,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const decree = def("Decree of Insight");
const bodyDeflect: CardDefinition = {
  id: "body-deflect",
  name: "Body Deflect Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 2,
  powerCost: [],
  might: 3,
  tags: [],
  keywords: [{ id: "deflect" }],
};
const otherUnit: CardDefinition = {
  id: "other-unit",
  name: "Other Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  might: 2,
  tags: [],
};
const defs = defsOf(decree, bodyDeflect, otherUnit);

describe("Decree of Insight: ignore [Deflect] while paying its cost; give an enemy Body unit -5 Might this turn.", () => {
  it("is registered with the ignore-Deflect cost modifier and the Body target", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Decree of Insight")).toBe(true);
    expect(CARD_SCRIPTS["Decree of Insight"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "modifyCost", ignoreDeflect: true } }],
      },
    ]);
  });

  it("pays only its Energy cost even when choosing an enemy Deflect unit, and gives it -5 Might", () => {
    const game = makeGame({ p1: { hand: [decree.id] }, p2: { base: [bodyDeflect.id] } }, defs);
    const [unit] = namedIn(game, "p2", "base", bodyDeflect.id);
    setPool(game, 1);
    game.play(decree.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(-2);
  });

  it("still requires its Energy cost", () => {
    const game = makeGame({ p1: { hand: [decree.id] }, p2: { base: [bodyDeflect.id] } }, defs);
    setPool(game, 0);
    expect(rejectionOf(() => game.play(decree.id)).code).toBe("cannot_pay_cost");
  });

  it("cannot target a non-Body unit", () => {
    const game = makeGame({ p1: { hand: [decree.id] }, p2: { base: [otherUnit.id] } }, defs);
    setPool(game, 1);
    expect(rejectionOf(() => game.play(decree.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", decree.id)).toHaveLength(1);
  });
});
