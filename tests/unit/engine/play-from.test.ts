import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  cardInstanceId,
  legalIntents,
  hashState,
  projectState,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
  type Step,
  prospectiveCost,
} from "@/lib/sim/engine";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import { cardScriptSchema } from "@/lib/sim/scripts/schema/card-script";
import { validateScript } from "@/lib/sim/scripts/validate";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/*
 * Jogar de outras zonas e custos alternativos (#67): Flow (829) e "play me from
 * your trash for [X]" (366.1, 356.1.a, 420.1.a).
 *
 * makeState: p1 joga (Main Phase, com Priority); c3 é a unidade na mão de p1 e c7
 * a carta de p2.
 */

const step = (value: object) => value as Step;

const base = { domains: ["fury" as const], tags: [] };

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  /** Spell [5] with [Flow] [2]. */
  flowSpell: {
    id: "flowSpell",
    name: "Flow Spell",
    type: "spell",
    energyCost: 5,
    powerCost: [],
    keywords: [{ id: "flow", value: { energy: 2 } }],
    ...base,
  },
  /** The same spell with a Flow cost that has a Power symbol: [Flow] [1][fury]. */
  flowPower: {
    id: "flowPower",
    name: "Flow Power",
    type: "spell",
    energyCost: 5,
    powerCost: [],
    keywords: [{ id: "flow", value: { energy: 1, power: ["fury"] } }],
    ...base,
  },
  /** Undying Legion fake: "You may play me from your trash for [3][C]." (366.1) */
  legion: {
    id: "legion",
    name: "Undying Legion",
    type: "unit",
    might: 3,
    energyCost: 6,
    powerCost: [],
    abilities: [
      {
        id: "fromTrash",
        kind: "passive",
        zone: "trash",
        effects: [
          {
            affects: "self",
            op: { kind: "permission", fromZone: "trash" },
            duration: "permanent",
          },
          {
            affects: "self",
            op: { kind: "modifyCost", replaceBase: { energy: 3, power: ["C"] } },
            duration: "permanent",
          },
        ],
      },
    ],
    ...base,
  },
  /** A spell with the same permission: playing it from the trash does not banish it. */
  tomb: {
    id: "tomb",
    name: "Tomb Spell",
    type: "spell",
    energyCost: 5,
    powerCost: [],
    abilities: [
      {
        id: "fromTrash",
        kind: "passive",
        zone: "trash",
        effects: [
          {
            affects: "self",
            op: { kind: "permission", fromZone: "trash" },
            duration: "permanent",
          },
          {
            affects: "self",
            op: { kind: "modifyCost", replaceBase: { energy: 1 } },
            duration: "permanent",
          },
        ],
      },
    ],
    ...base,
  },
  /** A unit that may be played from the Banishment. */
  exile: {
    id: "exile",
    name: "Exile",
    type: "unit",
    might: 1,
    energyCost: 4,
    powerCost: [],
    abilities: [
      {
        id: "fromBanishment",
        kind: "passive",
        zone: "banishment",
        effects: [
          {
            affects: "self",
            op: { kind: "permission", fromZone: "banishment" },
            duration: "permanent",
          },
          {
            affects: "self",
            op: { kind: "modifyCost", replaceBase: { energy: 1 } },
            duration: "permanent",
          },
        ],
      },
    ],
    ...base,
  },
  /** A plain spell: no permission to play from the trash. */
  plainSpell: {
    id: "plainSpell",
    name: "Plain Spell",
    type: "spell",
    energyCost: 0,
    powerCost: [],
    ...base,
  },
  /** A Reaction with [Flow] [1]: it keeps its timing from the Trash (829.1.b.2). */
  flowReaction: {
    id: "flowReaction",
    name: "Flow Reaction",
    type: "spell",
    energyCost: 4,
    powerCost: [],
    timing: "reaction",
    keywords: [{ id: "flow", value: { energy: 1 } }],
    ...base,
  },
  /** "Exhaust an enemy unit" with [Flow] [1]: it chooses a target as it is played. */
  flowTarget: {
    id: "flowTarget",
    name: "Flow Target",
    type: "spell",
    energyCost: 3,
    powerCost: [],
    keywords: [{ id: "flow", value: { energy: 1 } }],
    effect: step({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "t",
        },
        { kind: "exhaust", target: { bound: "t" } },
      ],
    }),
    ...base,
  },
  /** p2's Reaction that counters the spell it picks (426). */
  counter: {
    id: "counter",
    name: "Counter",
    type: "spell",
    energyCost: 0,
    powerCost: [],
    timing: "reaction",
    effect: step({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "item" },
        { kind: "counter", target: { bound: "item" } },
      ],
    }),
    ...base,
  },
};

const FLOW = cardInstanceId("c20");
const LEGION = cardInstanceId("c21");
const TOMB = cardInstanceId("c22");
const EXILE = cardInstanceId("c23");
const PLAIN_SPELL = cardInstanceId("c24");
const FLOW_POWER = cardInstanceId("c25");
const FOE_FLOW = cardInstanceId("c26");
const COUNTER = cardInstanceId("c27");
const PLAIN_UNIT = cardInstanceId("c30");
const FLOW_REACTION = cardInstanceId("c31");
const FLOW_TARGET = cardInstanceId("c32");
const FOE_UNIT = cardInstanceId("c33");

type Zone = "hand" | "trash" | "banishment" | "base";

function addCard(
  draft: Draft<GameState>,
  id: CardInstanceId,
  defId: string,
  seat: Seat,
  zone: Zone,
) {
  draft.cards[id] = {
    id,
    defId,
    owner: seat,
    controller: seat,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
  draft.players[seat][zone].push(id);
}

/** p1 holds Priority in their Main Phase with `energy` Energy and `fury` fury Power. */
function start(
  cards: readonly (readonly [CardInstanceId, string, Seat, Zone])[],
  energy = 0,
  fury = 0,
): GameState {
  return produce(makeState(), (draft) => {
    for (const [id, defId, seat, zone] of cards) addCard(draft, id, defId, seat, zone);
    draft.nextInstance = 40;
    draft.runePools.p1.energy = energy;
    draft.runePools.p1.power.fury = fury;
  });
}

const play = (cardId: CardInstanceId, seat: Seat = "p1"): IntentInput => ({
  type: "playCard",
  seat,
  cardId,
});

const run = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DEFS);

function rejection(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    run(state, intent);
  } catch (error) {
    return (error as { code?: IllegalIntentCode }).code;
  }
  return undefined;
}

/** Both players pass: the spell on top of the chain resolves and leaves it. */
function resolveChain(state: GameState): GameState {
  let s = run(state, { type: "passPriority", seat: "p1" }).state;
  s = run(s, { type: "passPriority", seat: "p2" }).state;
  return s;
}

const defIdsIn = (state: GameState, seat: Seat, zone: Zone) =>
  state.players[seat][zone].map((id) => state.cards[id]!.defId);

describe("Flow (829): playing a spell from the Trash", () => {
  it("plays from the trash paying only the Flow cost, and banishes it when it leaves the chain", () => {
    const state = start([[FLOW, "flowSpell", "p1", "trash"]], 2);
    const { state: onChain, events } = run(state, play(FLOW));

    expect(onChain.runePools.p1.energy).toBe(0); // 2, not the printed 5
    expect(onChain.players.p1.trash).toEqual([]);
    expect(onChain.chain.items).toHaveLength(1);
    expect(onChain.chain.items[0]!.playedVia).toBe("flow");
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "cardPlayed", defId: "flowSpell", playedVia: "flow" }),
    );
    assertConservation(onChain);

    const done = resolveChain(onChain);
    expect(done.chain.items).toEqual([]);
    expect(defIdsIn(done, "p1", "banishment")).toEqual(["flowSpell"]);
    expect(done.players.p1.trash).toEqual([]);
    assertConservation(done);
  });

  it("pays the Power symbols of the Flow cost too", () => {
    const state = start([[FLOW_POWER, "flowPower", "p1", "trash"]], 1, 0);
    expect(rejection(state, play(FLOW_POWER))).toBeDefined();
    const paid = produce(state, (draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    const after = run(paid, play(FLOW_POWER)).state;
    expect(after.runePools.p1.energy).toBe(0);
    expect(after.runePools.p1.power.fury).toBe(0);
  });

  it("rejects the play when the pool does not cover the Flow cost", () => {
    const state = start([[FLOW, "flowSpell", "p1", "trash"]], 1);
    expect(rejection(state, play(FLOW))).toBeDefined();
  });

  it("the same spell played from the hand costs its printed cost and goes to the trash", () => {
    const state = start([[FLOW, "flowSpell", "p1", "hand"]], 5);
    const { state: onChain } = run(state, play(FLOW));
    expect(onChain.runePools.p1.energy).toBe(0); // the printed [5]
    expect(onChain.chain.items[0]!.playedVia).toBeUndefined();

    const done = resolveChain(onChain);
    expect(defIdsIn(done, "p1", "trash")).toEqual(["flowSpell"]);
    expect(done.players.p1.banishment).toEqual([]);
  });

  it("the hand play is not Flow: with only the Flow cost in the pool it is rejected", () => {
    const state = start([[FLOW, "flowSpell", "p1", "hand"]], 2);
    expect(rejection(state, play(FLOW))).toBeDefined();
  });

  it("a Flow spell that is countered leaves the chain to the Banishment (829.1.b.1)", () => {
    const base = start(
      [
        [FLOW, "flowSpell", "p1", "trash"],
        [COUNTER, "counter", "p2", "hand"],
      ],
      2,
    );
    let s = run(base, play(FLOW)).state;
    s = run(s, { type: "passPriority", seat: "p1" }).state;
    s = run(s, play(COUNTER, "p2")).state;
    s = run(s, { type: "passPriority", seat: "p2" }).state;
    s = run(s, { type: "passPriority", seat: "p1" }).state;

    expect(s.chain.items).toEqual([]);
    expect(defIdsIn(s, "p1", "banishment")).toEqual(["flowSpell"]);
    expect(s.players.p1.trash).toEqual([]);
    expect(defIdsIn(s, "p2", "trash")).toEqual(["counter"]);
    assertConservation(s);
  });

  it("keeps the timing of the card: a normal spell waits for the Main Phase, a Reaction does not (829.1.b.2)", () => {
    // p2's turn is not now: a normal Flow spell of p2 cannot be played.
    const normal = start([[FOE_FLOW, "flowSpell", "p2", "trash"]], 0);
    const withPool = produce(normal, (draft) => {
      draft.runePools.p2.energy = 2;
    });
    expect(rejection(withPool, play(FOE_FLOW, "p2"))).toBe("invalid_timing");

    // A Reaction in the trash is played on top of p1's spell.
    const base = produce(
      start(
        [
          [PLAIN_SPELL, "plainSpell", "p1", "hand"],
          [FLOW_REACTION, "flowReaction", "p2", "trash"],
        ],
        0,
      ),
      (draft) => {
        draft.runePools.p2.energy = 1;
      },
    );
    let s = run(base, play(PLAIN_SPELL)).state;
    s = run(s, { type: "passPriority", seat: "p1" }).state;
    const reacted = run(s, play(FLOW_REACTION, "p2")).state;
    expect(reacted.runePools.p2.energy).toBe(0);
    expect(reacted.chain.items.at(-1)!.playedVia).toBe("flow");
  });

  it("a Flow spell that chooses a target asks first, plays from the trash and is banished", () => {
    const base = start(
      [
        [FLOW_TARGET, "flowTarget", "p1", "trash"],
        [FOE_UNIT, "unit", "p2", "base"],
      ],
      1,
    );
    const asked = run(base, play(FLOW_TARGET)).state;
    // Nothing happened yet (358.5): the spell is still in the Trash, the Energy unspent.
    expect(asked.pendingDecision).not.toBeNull();
    expect(asked.players.p1.trash).toHaveLength(1);
    expect(asked.chain.items).toEqual([]);
    expect(asked.runePools.p1.energy).toBe(1);

    const answered = run(asked, {
      type: "decide",
      seat: "p1",
      decisionId: asked.pendingDecision!.id,
      answer: [asked.pendingDecision!.options[0]!],
    }).state;
    expect(answered.runePools.p1.energy).toBe(0);
    expect(answered.chain.items[0]!.playedVia).toBe("flow");
    const done = resolveChain(answered);
    expect(defIdsIn(done, "p1", "banishment")).toEqual(["flowTarget"]);
    expect(done.players.p1.trash).toEqual([]);
    assertConservation(done);
  });

  it("is not playable from the trash of the opponent, nor from the Banishment", () => {
    const foe = start([[FOE_FLOW, "flowSpell", "p2", "trash"]], 2);
    expect(rejection(foe, play(FOE_FLOW))).toBe("invalid_target");
    const banished = start([[FLOW, "flowSpell", "p1", "banishment"]], 2);
    expect(rejection(banished, play(FLOW))).toBe("invalid_target");
  });
});

describe("a permission to play from another zone (366.1, 356.1.a)", () => {
  // #682: the UI prices cards on the projected view, where `nextInstance` is scrubbed to 0.
  it("prospectiveCost on a projected view never mints over an existing id", () => {
    const first = cardInstanceId("c0");
    const state = start([[first, "legion", "p1", "trash"]], 3, 1);
    const view = projectState(state, "p1");
    expect(view.nextInstance).toBe(0);
    expect(view.cards[first]).toBeDefined();
    const before = JSON.stringify(view);
    const cost = prospectiveCost(view, "p1", first, DEFS.legion!, DEFS, DEFAULT_RULES);
    expect(cost).not.toBeNull();
    expect(JSON.stringify(view)).toBe(before);
    expect(view.nextInstance).toBe(0);
  });

  it("prospectiveCost leaves the real state, nextInstance included, untouched", () => {
    const state = start([[LEGION, "legion", "p1", "trash"]], 3, 1);
    const next = state.nextInstance;
    const cost = prospectiveCost(state, "p1", LEGION, DEFS.legion!, DEFS, DEFAULT_RULES);
    expect(cost).not.toBeNull();
    expect(state.nextInstance).toBe(next);
    expect(Object.keys(state.cards).every((id) => Number(id.slice(1)) < state.nextInstance)).toBe(
      true,
    );
  });

  it("Undying Legion fake plays from the trash for [3][C] instead of its printed cost", () => {
    const state = start([[LEGION, "legion", "p1", "trash"]], 3, 1);
    const { state: after, events } = run(state, play(LEGION));
    expect(after.runePools.p1.energy).toBe(0);
    expect(after.runePools.p1.power.fury).toBe(0);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "cardPlayed", defId: "legion", playedVia: "permission" }),
    );
    // A unit leaves the chain at once, into the Base (359.2.c).
    expect(defIdsIn(after, "p1", "trash")).toEqual([]);
    expect(after.chain.items).toEqual([]);
    expect(defIdsIn(after, "p1", "base")).toContain("legion");
    assertConservation(after);
  });

  it("is rejected when the pool lacks the [C] Power or the Energy", () => {
    expect(rejection(start([[LEGION, "legion", "p1", "trash"]], 3, 0), play(LEGION))).toBeDefined();
    expect(rejection(start([[LEGION, "legion", "p1", "trash"]], 2, 1), play(LEGION))).toBeDefined();
  });

  it("Undying Legion fake is not playable from the Banishment", () => {
    const state = start([[LEGION, "legion", "p1", "banishment"]], 6, 1);
    expect(rejection(state, play(LEGION))).toBe("invalid_target");
  });

  it("a card in the trash with no permission is still rejected", () => {
    const unit = start([[PLAIN_UNIT, "unit", "p1", "trash"]], 9, 9);
    expect(rejection(unit, play(PLAIN_UNIT))).toBe("invalid_target");
    const spell = start([[PLAIN_SPELL, "plainSpell", "p1", "trash"]], 9, 9);
    expect(rejection(spell, play(PLAIN_SPELL))).toBe("invalid_target");
  });

  it("the permission only works in the zone it names", () => {
    // Legion's passive is for the trash: in the hand it does not change the cost (366.1).
    const state = start([[LEGION, "legion", "p1", "hand"]], 3, 1);
    expect(rejection(state, play(LEGION))).toBeDefined();
  });

  it("a spell played through a permission is marked and goes to the trash, not the Banishment", () => {
    const state = start([[TOMB, "tomb", "p1", "trash"]], 1);
    const { state: onChain } = run(state, play(TOMB));
    expect(onChain.runePools.p1.energy).toBe(0);
    expect(onChain.chain.items[0]!.playedVia).toBe("permission");
    const done = resolveChain(onChain);
    expect(defIdsIn(done, "p1", "trash")).toEqual(["tomb"]);
    expect(done.players.p1.banishment).toEqual([]);
  });

  it("works from the Banishment when the permission says so", () => {
    const state = start([[EXILE, "exile", "p1", "banishment"]], 1);
    const after = run(state, play(EXILE)).state;
    expect(after.runePools.p1.energy).toBe(0);
    expect(defIdsIn(after, "p1", "banishment")).toEqual([]);
    expect(defIdsIn(after, "p1", "base")).toContain("exile");
  });

  it("an effect that grants the permission to the player works too", () => {
    const state = produce(start([[PLAIN_UNIT, "unit", "p1", "trash"]], 2, 1), (draft) => {
      draft.effects.push({
        id: "grant",
        timestamp: 1,
        sourceId: cardInstanceId("c9"),
        target: "p1",
        layer: null,
        duration: "thisTurn",
        op: { kind: "permission", fromZone: "trash" },
      });
    });
    const after = run(state, play(PLAIN_UNIT)).state;
    expect(defIdsIn(after, "p1", "base")).toContain("unit");
  });
});

describe("legal intents and projection", () => {
  const playsOf = (state: GameState, seat: Seat = "p1") =>
    legalIntents(state, seat, DEFS, DEFAULT_RULES)
      .filter((intent) => intent.type === "playCard")
      .map((intent) => (intent as { cardId: string }).cardId);

  it("trusted preserves the ordered list and transitions for Trash and Banishment", () => {
    const state = start(
      [
        [FLOW, "flowSpell", "p1", "trash"],
        [LEGION, "legion", "p1", "trash"],
        [EXILE, "exile", "p1", "banishment"],
        [FOE_FLOW, "flowSpell", "p2", "trash"],
      ],
      6,
      1,
    );
    for (const seat of ["p1", "p2"] as const) {
      const normal = legalIntents(state, seat, DEFS);
      const trusted = legalIntents(state, seat, DEFS, DEFAULT_RULES, { trusted: true });
      expect(trusted).toEqual(normal);
      for (const intent of trusted) {
        const expected = applyIntent(state, intent, DEFS);
        const actual = applyIntent(state, intent, DEFS, DEFAULT_RULES, { trusted: true });
        expect(hashState(actual.state)).toBe(hashState(expected.state));
        expect(actual.events).toEqual(expected.events);
      }
    }
  });

  it("offers the plays from the trash the pool can pay, and no others", () => {
    const state = start(
      [
        [FLOW, "flowSpell", "p1", "trash"],
        [LEGION, "legion", "p1", "trash"],
        [EXILE, "exile", "p1", "trash"],
        [PLAIN_SPELL, "plainSpell", "p1", "trash"],
        [FOE_FLOW, "flowSpell", "p2", "trash"],
      ],
      3,
      1,
    );
    const ids = playsOf(state);
    expect(ids).toContain(FLOW);
    expect(ids).toContain(LEGION);
    expect(ids).not.toContain(EXILE);
    expect(ids).not.toContain(PLAIN_SPELL);
    expect(ids).not.toContain(FOE_FLOW);
  });

  it("offers a banished card with a permission, not the one without", () => {
    const state = start(
      [
        [EXILE, "exile", "p1", "banishment"],
        [LEGION, "legion", "p1", "banishment"],
      ],
      3,
      1,
    );
    const ids = playsOf(state);
    expect(ids).toContain(EXILE);
    expect(ids).not.toContain(LEGION);
  });

  it("every offered intent is accepted by the engine", () => {
    const state = start(
      [
        [FLOW, "flowSpell", "p1", "trash"],
        [LEGION, "legion", "p1", "trash"],
        [TOMB, "tomb", "p1", "trash"],
      ],
      6,
      1,
    );
    const offered = legalIntents(state, "p1", DEFS, DEFAULT_RULES).filter(
      (intent) => intent.type === "playCard",
    );
    expect(offered.length).toBeGreaterThanOrEqual(3);
    for (const intent of offered) expect(rejection(state, intent)).toBeUndefined();
  });

  it("the chain item mark is public: the opponent's view carries playedVia", () => {
    const state = start([[FLOW, "flowSpell", "p1", "trash"]], 2);
    const onChain = run(state, play(FLOW)).state;
    expect(projectState(onChain, "p2").chain.items[0]!.playedVia).toBe("flow");
  });
});

describe("scripts", () => {
  it("the DSL expresses Undying Legion's passive and a Flow cost", () => {
    const legion = cardScriptSchema.parse({
      name: "Undying Legion",
      abilities: [DEFS.legion!.abilities![0]],
    });
    expect(validateScript(legion)).toEqual([]);
    const flow = cardScriptSchema.parse({
      name: "Flow Spell",
      abilities: [],
      keywords: [{ id: "flow", value: { energy: 2 } }],
    });
    expect(validateScript(flow)).toEqual([]);
  });
});
