import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  evaluateCondition,
  type CardDefinition,
  type CardInstanceId,
  type EvalContext,
} from "@/lib/sim/engine";
import { conditionSchema } from "@/lib/sim/scripts";
import { scenario } from "../scripts/harness";
import { defsOf, free, makeGame, namedIn, playOut, type Game } from "../scripts/lot-344/helpers";

const filler: CardDefinition = {
  id: "filler",
  name: "filler",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};

function context(game: Game, source: CardInstanceId): EvalContext {
  return {
    defs: game.defs,
    rules: DEFAULT_RULES,
    source,
    controller: "p1",
    bindings: {},
  };
}

const zap: CardDefinition = {
  id: "zap",
  name: "zap",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 1 },
    ],
  },
};

const mend: CardDefinition = {
  id: "mend",
  name: "mend",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "heal", target: { bound: "target" } },
    ],
  },
};

describe("#494: damage received this turn and hasBeenDealtDamageThisTurn", () => {
  it("accepts the condition in the DSL schema", () => {
    expect(conditionSchema.parse({ kind: "hasBeenDealtDamageThisTurn" })).toEqual({
      kind: "hasBeenDealtDamageThisTurn",
    });
    expect(
      conditionSchema.parse({ kind: "hasBeenDealtDamageThisTurn", of: { bound: "it" } }),
    ).toEqual({ kind: "hasBeenDealtDamageThisTurn", of: { bound: "it" } });
    expect(
      conditionSchema.safeParse({ kind: "hasBeenDealtDamageThisTurn", extra: 1 }).success,
    ).toBe(false);
  });

  it("tracks damage received per unit this turn, keeps it after a heal, and resets on the next turn", () => {
    const ward = free("Mournful Witness");
    const bystander = free("Daring Poro");
    const game = scenario(
      {
        p1: { base: [ward.id, bystander.id], hand: [zap.id, mend.id] },
        p2: { mainDeck: [filler.id, filler.id] },
      },
      defsOf(ward, bystander, zap, mend, filler),
      [],
    );
    const wardId = namedIn(game, "p1", "base", ward.id)[0]!;
    const bystanderId = namedIn(game, "p1", "base", bystander.id)[0]!;
    const condition = { kind: "hasBeenDealtDamageThisTurn" } as const;

    expect(evaluateCondition(game.state, condition, context(game, wardId))).toBe(false);
    expect(game.state.turnCounters.damageReceivedByUnit[wardId] ?? 0).toBe(0);

    game.play(zap.id);
    playOut(game, { pick: () => [wardId] });
    expect(game.state.cards[wardId]!.damage).toBe(1);
    expect(game.state.turnCounters.damageReceivedByUnit[wardId]).toBe(1);
    expect(evaluateCondition(game.state, condition, context(game, wardId))).toBe(true);
    expect(evaluateCondition(game.state, condition, context(game, bystanderId))).toBe(false);

    game.play(mend.id);
    playOut(game, { pick: () => [wardId] });
    expect(game.state.cards[wardId]!.damage).toBe(0);
    expect(evaluateCondition(game.state, condition, context(game, wardId))).toBe(true);

    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.turnCounters.damageReceivedByUnit).toEqual({});
    expect(evaluateCondition(game.state, condition, context(game, wardId))).toBe(false);
  });

  it("evaluates the condition for another bound unit with of", () => {
    const ward = free("Mournful Witness");
    const other = free("Daring Poro");
    const game = makeGame(
      { p1: { base: [ward.id, other.id] }, p2: {} },
      defsOf(ward, other, filler),
    );
    const wardId = namedIn(game, "p1", "base", ward.id)[0]!;
    const otherId = namedIn(game, "p1", "base", other.id)[0]!;
    game.edit((draft) => {
      draft.turnCounters.damageReceivedByUnit[otherId] = 2;
    });
    const condition = {
      kind: "hasBeenDealtDamageThisTurn",
      of: { bound: "it" },
    } as const;
    const ctx = { ...context(game, wardId), bindings: { it: [otherId] } };
    expect(evaluateCondition(game.state, condition, ctx)).toBe(true);
  });
});
