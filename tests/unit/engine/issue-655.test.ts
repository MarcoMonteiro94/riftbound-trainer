import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  IllegalIntentError,
  engineRules,
  InternalEngineError,
  legalIntents,
  runSteps,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const REACTION = [{ id: "reaction" as const }];
const RULES = engineRules();

function gear(
  id: string,
  domains: CardDefinition["domains"],
  abilities: readonly Ability[],
): CardDefinition {
  return { id, name: id, type: "gear", domains, energyCost: 0, powerCost: [], tags: [], abilities };
}

function rune(
  id: string,
  domains: CardDefinition["domains"],
  abilities: readonly Ability[],
): CardDefinition {
  return { id, name: id, type: "rune", domains, energyCost: 0, powerCost: [], tags: [], abilities };
}

const ADD_C: Step = { kind: "add", power: ["C"] };

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  // A multi-domain gear whose activated ability adds [C].
  dualAddGear: gear(
    "dualAddGear",
    ["fury", "calm"],
    [
      {
        id: "addC",
        kind: "activated",
        cost: {},
        effect: ADD_C,
      },
    ],
  ),
  // The same Add [C] nested inside a control step.
  dualNestedGear: gear(
    "dualNestedGear",
    ["fury", "calm"],
    [
      {
        id: "addC",
        kind: "activated",
        cost: {},
        effect: { kind: "may", step: ADD_C },
      },
    ],
  ),
  // A multi-domain rune whose recycle adds [C].
  dualRune: rune(
    "dualRune",
    ["fury", "calm"],
    [
      {
        id: "exhaust",
        kind: "activated",
        keywords: REACTION,
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1 },
      },
      {
        id: "recycle",
        kind: "activated",
        keywords: REACTION,
        cost: { recycleSelf: true },
        effect: ADD_C,
      },
    ],
  ),
  // 378.2: any player may use this rune's exhaust ability.
  anyPlayerRune: rune(
    "anyPlayerRune",
    ["fury"],
    [
      {
        id: "exhaust",
        kind: "activated",
        anyPlayer: true,
        keywords: REACTION,
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1 },
      },
    ],
  ),
  // 378.2: any player may exhaust this gear to Add [1] (also usable in payWith).
  anyPlayerGear: gear(
    "anyPlayerGear",
    ["fury"],
    [
      {
        id: "add",
        kind: "activated",
        anyPlayer: true,
        keywords: REACTION,
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1 },
      },
    ],
  ),
  // A spell that costs {1}.
  oneSpell: {
    id: "oneSpell",
    name: "oneSpell",
    type: "spell",
    domains: ["fury"],
    energyCost: 1,
    powerCost: [],
    tags: [],
  },
  // A multi-domain spell whose effect adds [C] (non-activated path).
  dualSpell: {
    id: "dualSpell",
    name: "dualSpell",
    type: "spell",
    domains: ["fury", "calm"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    effect: ADD_C,
  },
};

type Zone = "hand" | "base";

function setup(cards: readonly { defId: string; seat: Seat; zone: Zone }[]): {
  state: GameState;
  ids: CardInstanceId[];
} {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const c of cards) {
      const id = cardInstanceId(`x${draft.nextInstance}`);
      draft.nextInstance += 1;
      draft.cards[id] = {
        id,
        defId: c.defId,
        owner: c.seat,
        controller: c.seat,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[c.seat][c.zone].push(id);
      ids.push(id);
    }
  });
  return { state, ids };
}

function rejection(
  state: GameState,
  intent: IntentInput,
): { code: string; message: string } | null {
  try {
    applyIntent(state, intent, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return { code: error.code, message: error.message };
    throw error;
  }
  return null;
}

/* ---------------------------------------------------------------- */
/*  Add [C] from a multi-domain source (163.2.a.1)                  */
/* ---------------------------------------------------------------- */

describe("Add [C] from a multi-domain source is refused with a clear error", () => {
  it("legalIntents omits the activated ability and applyIntent rejects it without changing state", () => {
    const { state, ids } = setup([{ defId: "dualAddGear", seat: "p1", zone: "base" }]);
    const gearId = ids[0]!;
    const before = structuredClone(state);
    expect(
      legalIntents(state, "p1", DEFS).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === gearId &&
          intent.abilityId === "addC",
      ),
    ).toBe(false);
    const rejected = rejection(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: gearId,
      abilityId: "addC",
    });
    expect(rejected?.code).toBe("invalid_target");
    expect(rejected?.message).toMatch(/several domains.*Add \[C\].*not modelled/i);
    expect(state).toEqual(before);
  });

  it("finds the Add [C] nested inside control steps too", () => {
    const { state, ids } = setup([{ defId: "dualNestedGear", seat: "p1", zone: "base" }]);
    const gearId = ids[0]!;
    expect(
      legalIntents(state, "p1", DEFS).some(
        (intent) => intent.type === "activateAbility" && intent.sourceId === gearId,
      ),
    ).toBe(false);
    const rejected = rejection(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: gearId,
      abilityId: "addC",
    });
    expect(rejected?.code).toBe("invalid_target");
    expect(rejected?.message).toMatch(/several domains.*Add \[C\].*not modelled/i);
  });

  it("refuses a multi-domain rune's recycle through activateRune", () => {
    const { state, ids } = setup([{ defId: "dualRune", seat: "p1", zone: "base" }]);
    const runeId = ids[0]!;
    expect(
      legalIntents(state, "p1", DEFS).some(
        (intent) =>
          intent.type === "activateRune" &&
          intent.runeId === runeId &&
          intent.ability === "recycle",
      ),
    ).toBe(false);
    const rejected = rejection(state, {
      type: "activateRune",
      seat: "p1",
      runeId,
      ability: "recycle",
    });
    expect(rejected?.code).toBe("invalid_target");
    expect(rejected?.message).toMatch(/several domains.*Add \[C\].*not modelled/i);
  });

  it("throws an explicit engine error for the non-activated Add step, never resolving wrong", () => {
    const { state, ids } = setup([{ defId: "dualSpell", seat: "p1", zone: "base" }]);
    const before = structuredClone(state);
    const events: GameEvent[] = [];
    expect(() =>
      produce(state, (draft: Draft<GameState>) => {
        runSteps(
          draft,
          {
            source: ids[0]!,
            sourceType: "spell",
            controller: "p1",
            bindings: {},
            targets: {},
            modes: [],
          },
          [ADD_C],
          { defs: DEFS, events, rules: RULES },
        );
      }),
    ).toThrow(InternalEngineError);
    expect(state).toEqual(before);
  });
});

/* ---------------------------------------------------------------- */
/*  378.2: abilities other players may activate                     */
/* ---------------------------------------------------------------- */

describe("378.2: any player may activate an ability", () => {
  it("offers and runs an opponent's anyPlayer rune through activateRune", () => {
    const { state, ids } = setup([{ defId: "anyPlayerRune", seat: "p1", zone: "base" }]);
    const runeId = ids[0]!;
    const p2Turn = produce(state, (draft: Draft<GameState>) => {
      draft.chain.priority = "p2";
    });
    expect(
      legalIntents(p2Turn, "p2", DEFS).some(
        (intent) =>
          intent.type === "activateRune" &&
          intent.runeId === runeId &&
          intent.ability === "exhaust",
      ),
    ).toBe(true);
    const { state: next, events } = applyIntent(
      p2Turn,
      { type: "activateRune", seat: "p2", runeId, ability: "exhaust" },
      DEFS,
    );
    expect(next.runePools.p2.energy).toBe(1);
    expect(next.runePools.p1.energy).toBe(0);
    expect(next.cards[runeId]!.exhausted).toBe(true);
    expect(events[0]).toMatchObject({
      kind: "runeActivated",
      seat: "p2",
      ability: "exhaust",
      added: { energy: 1 },
    });
  });

  it("keeps an opponent's ordinary rune private to its controller", () => {
    const { state, ids } = setup([{ defId: "rune", seat: "p1", zone: "base" }]);
    const p2Turn = produce(state, (draft: Draft<GameState>) => {
      draft.chain.priority = "p2";
    });
    expect(
      legalIntents(p2Turn, "p2", DEFS).some(
        (intent) => intent.type === "activateRune" && intent.runeId === ids[0],
      ),
    ).toBe(false);
    expect(
      rejection(p2Turn, {
        type: "activateRune",
        seat: "p2",
        runeId: ids[0]!,
        ability: "exhaust",
      })?.code,
    ).toBe("not_controller");
  });

  it("offers an opponent's anyPlayer gear through legalIntents and activateAbility", () => {
    const { state, ids } = setup([{ defId: "anyPlayerGear", seat: "p1", zone: "base" }]);
    const gearId = ids[0]!;
    const p2Turn = produce(state, (draft: Draft<GameState>) => {
      draft.chain.priority = "p2";
    });
    expect(
      legalIntents(p2Turn, "p2", DEFS).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === gearId &&
          intent.abilityId === "add",
      ),
    ).toBe(true);
    const next = applyIntent(
      p2Turn,
      { type: "activateAbility", seat: "p2", sourceId: gearId, abilityId: "add" },
      DEFS,
    ).state;
    expect(next.runePools.p2.energy).toBe(1);
    expect(next.runePools.p1.energy).toBe(0);
    expect(next.cards[gearId]!.exhausted).toBe(true);
  });

  it("can pay a cost with an opponent's anyPlayer Add gear via payWith", () => {
    const { state, ids } = setup([
      { defId: "oneSpell", seat: "p1", zone: "hand" },
      { defId: "anyPlayerGear", seat: "p2", zone: "base" },
    ]);
    const [spellId, gearId] = ids as [CardInstanceId, CardInstanceId];
    const next = applyIntent(
      state,
      {
        type: "playCard",
        seat: "p1",
        cardId: spellId,
        payWith: [{ sourceId: gearId, abilityId: "add" }],
      },
      DEFS,
    ).state;
    expect(next.players.p1.hand).not.toContain(spellId);
    expect(next.chain.items).toHaveLength(1);
    expect(next.runePools.p1.energy).toBe(0);
    expect(next.cards[gearId]!.exhausted).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  Delayed abilities: explicit runtime refusal                     */
/* ---------------------------------------------------------------- */

describe("Delayed abilities outside the modelled kinds fail explicitly", () => {
  function delayedSpell(id: string, delayed: unknown): CardDefinition {
    return {
      id,
      name: id,
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      effect: { kind: "createDelayed", delayed } as Step,
    };
  }

  const DELAYED_DEFS: CardDefinitionMap = {
    ...DEFS,
    delayedActivated: delayedSpell("delayedActivated", {
      window: { duration: "thisTurn" },
      ability: { id: "d", kind: "activated", cost: {}, effect: { kind: "draw", amount: 1 } },
    }),
    delayedTriggerCost: delayedSpell("delayedTriggerCost", {
      window: { duration: "thisTurn" },
      ability: {
        id: "d",
        kind: "triggered",
        trigger: { event: "unitKilled" },
        cost: { energy: 1 },
        effect: { kind: "draw", amount: 1 },
      },
    }),
  };

  function tryCreate(defId: string): Error | null {
    const { state, ids } = setup([{ defId, seat: "p1", zone: "base" }]);
    try {
      produce(state, (draft: Draft<GameState>) => {
        runSteps(
          draft,
          {
            source: ids[0]!,
            sourceType: "spell",
            controller: "p1",
            bindings: {},
            targets: {},
            modes: [],
          },
          [DELAYED_DEFS[defId]!.effect!],
          { defs: DELAYED_DEFS, events: [], rules: RULES },
        );
      });
    } catch (error) {
      if (error instanceof Error) return error;
      throw error;
    }
    return null;
  }

  it("refuses a Delayed Activated ability with a clear error", () => {
    const error = tryCreate("delayedActivated");
    expect(error).toBeInstanceOf(InternalEngineError);
    expect(error?.message).toMatch(/Delayed activated ability is not modelled/);
  });

  it("refuses a Delayed Trigger with a cost with a clear error", () => {
    const error = tryCreate("delayedTriggerCost");
    expect(error).toBeInstanceOf(InternalEngineError);
    expect(error?.message).toMatch(/Delayed Trigger with a cost is not modelled/);
  });
});
