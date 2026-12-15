import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, matchesFilter, score, type GameState } from "@/lib/sim/engine";
import { effectOpSchema, objectFilterSchema } from "@/lib/sim/scripts";
import { DEFS, makeState } from "./fixtures";

describe("lot #391: DSL predicates and permissions", () => {
  it("accepts the new filter predicates in the schema", () => {
    for (const filter of [
      { type: "unit", attacking: true },
      { type: "battlefield", conqueredThisTurn: true },
      { type: "unit", zone: "chain", playedFromHand: false },
    ]) {
      expect(objectFilterSchema.parse(filter)).toEqual(filter);
    }
  });

  it("accepts the new permission fields in the schema", () => {
    const conquered = {
      kind: "permission",
      toLocation: "battlefield",
      conqueredThisTurn: true,
      only: true,
      types: ["unit"],
    };
    const attacking = {
      kind: "permission",
      toLocation: "battlefield",
      attackingBattlefield: true,
      types: ["unit"],
    };
    expect(effectOpSchema.parse(conquered)).toEqual(conquered);
    expect(effectOpSchema.parse(attacking)).toEqual(attacking);
  });

  it("tracks only Conquer in conqueredThisTurn, not Hold", () => {
    const state = makeState();
    const battlefield = state.battlefields[0]!.card;
    const ctx = { defs: DEFS, events: [], rules: DEFAULT_RULES };
    const held: GameState = produce(state, (draft) => {
      score(draft, "p1", battlefield, "hold", ctx);
    });
    expect(held.scoredThisTurn.p1).toEqual([battlefield]);
    expect(held.conqueredThisTurn.p1).toEqual([]);
    const conquered: GameState = produce(state, (draft) => {
      score(draft, "p1", battlefield, "conquer", ctx);
    });
    expect(conquered.scoredThisTurn.p1).toEqual([battlefield]);
    expect(conquered.conqueredThisTurn.p1).toEqual([battlefield]);
    const ctxFilter = {
      defs: DEFS,
      rules: { effectProviders: DEFAULT_RULES.effectProviders },
      source: null,
      controller: "p1" as const,
      bindings: {},
    };
    const filter = { type: "battlefield" as const, conqueredThisTurn: true };
    expect(matchesFilter(held, battlefield, filter, ctxFilter)).toBe(false);
    expect(matchesFilter(conquered, battlefield, filter, ctxFilter)).toBe(true);
  });
});
