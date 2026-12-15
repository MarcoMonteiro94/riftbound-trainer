import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  collectTriggers,
  drawCards,
  engineRules,
  markCleanup,
  settleChain,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
  type Step,
  type StepHandler,
} from "@/lib/sim/engine";
import { abilitySchema } from "@/lib/sim/scripts";
import { leaf } from "../scripts/fixtures";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fake steps and scripts                                          */
/* ---------------------------------------------------------------- */

/** Appends `digit` to p1's points (12 means 1 then 2), so the order shows. */
interface TestCounterStep {
  readonly kind: "testCounter";
  readonly digit: number;
}

const testCounter: StepHandler<TestCounterStep> = {
  run: (draft, step) => {
    const p1 = draft.players.p1;
    p1.points = p1.points * 10 + step.digit;
    return { did: true };
  },
};

/** "Draw `count`": the controller draws, reporting `drew`. */
interface TestDrawStep {
  readonly kind: "testDraw";
  readonly count: number;
}

const testDraw: StepHandler<TestDrawStep> = {
  run: (draft, step, env) => {
    const seat = env.frame.controller;
    const drawn = drawCards(draft, seat, step.count, env.ctx.rules, env.ctx.events);
    if (drawn.length > 0) env.ctx.events.push({ kind: "drew", seat, cards: drawn });
    return { did: drawn.length > 0, value: drawn };
  },
};

const counter = (digit: number): Step =>
  ({ kind: "testCounter", digit }) satisfies TestCounterStep as unknown as Step;
const draw = (count: number): Step =>
  ({ kind: "testDraw", count }) satisfies TestDrawStep as unknown as Step;

const unitDef = (
  id: string,
  abilities: readonly Ability[],
  extra: object = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
  abilities,
  ...extra,
});

const spellDef = (id: string, effect: Step): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

const playedUnit = (id: string, effect: Step): Ability => ({
  id,
  kind: "triggered",
  trigger: { event: "cardPlayed", filter: { type: "unit" } },
  effect,
});

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  // "When you play me, draw 1."
  playDraw: unitDef("playDraw", [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: draw(1),
    },
  ]),
  // Two abilities on the same event.
  twoWatcher: unitDef("twoWatcher", [playedUnit("a", counter(1)), playedUnit("b", counter(2))]),
  watcher: unitDef("watcher", [playedUnit("w", counter(5))]),
  // "When you play me, you may pay [1] to draw 1."
  mayPay: unitDef("mayPay", [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
      effect: draw(1),
    },
  ]),
  // "Once each turn, when you draw, …"
  drawOnce: unitDef("drawOnce", [
    {
      id: "onDraw",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "drew", player: "you" },
      effect: counter(1),
    },
  ]),
  // "When you draw, …"
  drawEach: unitDef("drawEach", [
    {
      id: "onDraw",
      kind: "triggered",
      trigger: { event: "drew", player: "you" },
      effect: counter(1),
    },
  ]),
  // "When a friendly unit dies, …"
  deathWatcher: unitDef("deathWatcher", [
    {
      id: "onDeath",
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { type: "unit", controller: "friendly" } },
      effect: counter(1),
    },
  ]),
  // "When I conquer, …"
  conqueror: unitDef("conqueror", [
    {
      id: "onConquer",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: counter(1),
    },
  ]),
  // "When I attack, …"
  attacker: unitDef("attacker", [
    {
      id: "onAttack",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: counter(1),
    },
  ]),
  // "When an opponent plays a unit, …"
  opponentWatcher: unitDef("opponentWatcher", [
    {
      id: "theirs",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "opponent", filter: { type: "unit" } },
      effect: counter(7),
    },
  ]),
  // "When one of your phases starts, …"
  endingWatcher: unitDef("endingWatcher", [
    {
      id: "ending",
      kind: "triggered",
      trigger: { event: "phaseStarted", player: "you" },
      effect: counter(1),
    },
  ]),
  // Listens to the engine's own bookkeeping, which never triggers.
  cleanupWatcher: unitDef("cleanupWatcher", [
    { id: "loop", kind: "triggered", trigger: { event: "cleanup" }, effect: counter(1) },
  ]),
  drawSpell: spellDef("drawSpell", draw(1)),
  drawThenMay: spellDef("drawThenMay", {
    kind: "sequence",
    steps: [draw(1), { kind: "may", step: counter(3) }],
  } as Step),
};

const RULES: EngineRules = engineRules({
  stepHandlers: {
    testCounter: testCounter as StepHandler,
    testDraw: testDraw as StepHandler,
  },
});

type Zone = "hand" | "base" | "mainDeck";

/** A game where nobody wins on points, with these cards added (fresh ids, in order). */
function setup(
  cards: readonly { defId: string; seat: Seat; zone: Zone }[],
  tweak: (draft: Draft<GameState>, ids: CardInstanceId[]) => void = () => {},
): { state: GameState; ids: CardInstanceId[] } {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const c of cards) {
      const id = cardInstanceId(`c${draft.nextInstance}`);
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
    tweak(draft, ids);
  });
  return { state, ids };
}

const run = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DEFS, RULES);
const apply = (state: GameState, intent: IntentInput) => run(state, intent).state;
const play = (state: GameState, seat: Seat, cardId: CardInstanceId) =>
  apply(state, { type: "playCard", seat, cardId });
const pass = (state: GameState, seat: Seat) => apply(state, { type: "passPriority", seat });
const passBoth = (state: GameState) => {
  const first = state.chain.priority!;
  return pass(pass(state, first), first === "p1" ? "p2" : "p1");
};
const decide = (state: GameState, answer: unknown) =>
  run(state, {
    type: "decide",
    seat: state.pendingDecision!.seat,
    decisionId: state.pendingDecision!.id,
    answer,
  } as IntentInput);
const triggerOf = (state: GameState, abilityId: string) =>
  state.pendingTriggers.find((trigger) => trigger.abilityId === abilityId)!;

/* ---------------------------------------------------------------- */
/*  Acceptance criteria                                             */
/* ---------------------------------------------------------------- */

describe("Play Effects (383.4.a)", () => {
  it('"When you play me, draw 1": the trigger goes on the chain Pending → Finalized, and draws after two passes', () => {
    const { state, ids } = setup([{ defId: "playDraw", seat: "p1", zone: "hand" }]);
    const [card] = ids as [CardInstanceId];
    const hand = state.players.p1.hand.length;

    const played = run(state, { type: "playCard", seat: "p1", cardId: card });
    const after = played.state;
    // The unit entered the board first; then its trigger went on the chain.
    const unit = after.players.p1.base.find((id) => after.cards[id]!.defId === "playDraw")!;
    expect(unit).toBeDefined();
    expect(after.chain.items).toHaveLength(1);
    const item = after.chain.items[0]!;
    expect(item).toMatchObject({
      kind: "ability",
      controller: "p1",
      origin: "triggered",
      status: "finalized",
      abilityId: "onPlay",
      sourceId: unit,
    });
    expect(item.frame?.source).toBe(unit);
    expect(after.chain.openedBy).toBe("triggered");
    // Pending (319.3) then Finalized (319.4), after the unit's own finalization.
    const reasons = played.events.flatMap((e) => (e.kind === "cleanup" ? e.reasons : []));
    expect(reasons.filter((r) => r === "chainItemFinalized").length).toBeGreaterThanOrEqual(2);
    expect(after.pendingTriggers).toEqual([]);
    expect(after.chain.priority).toBe("p1");
    expect(after.players.p1.hand).toHaveLength(hand - 1);

    const resolved = passBoth(after);
    expect(resolved.chain.items).toEqual([]);
    expect(resolved.players.p1.hand).toHaveLength(hand);
  });
});

describe("ordering simultaneous triggers (383.3.d)", () => {
  it("a Play Effect and another trigger of the same player on the same play are ordered together, with the unit on the board", () => {
    const { state, ids } = setup([
      { defId: "watcher", seat: "p1", zone: "base" },
      { defId: "playDraw", seat: "p1", zone: "hand" },
    ]);
    const asked = play(state, "p1", ids[1]!);
    expect(asked.pendingDecision).toMatchObject({ seat: "p1", kind: "orderItems" });
    expect(asked.chain.items).toEqual([]);
    const unit = asked.players.p1.base.find((id) => asked.cards[id]!.defId === "playDraw")!;
    expect(triggerOf(asked, "onPlay").sourceId).toBe(unit);

    const answer = ["onPlay", "w"].map((abilityId) => triggerOf(asked, abilityId).id);
    const ordered = decide(asked, answer).state;
    expect(ordered.chain.items.map((item) => item.abilityId)).toEqual(["onPlay", "w"]);
  });

  it("the Turn Player's Play Effect goes on the chain before an opponent's trigger on the same play (383.3.d.1)", () => {
    const { state, ids } = setup([
      { defId: "opponentWatcher", seat: "p2", zone: "base" },
      { defId: "playDraw", seat: "p1", zone: "hand" },
    ]);
    const after = play(state, "p1", ids[1]!);
    expect(after.chain.items.map((item) => [item.controller, item.abilityId])).toEqual([
      ["p1", "onPlay"],
      ["p2", "theirs"],
    ]);
  });

  it.each([
    [["b", "a"], 12],
    [["a", "b"], 21],
  ] as const)(
    "two of the same player: orderItems %j puts them on the chain in that order (last resolves first)",
    (order, points) => {
      const { state, ids } = setup([
        { defId: "twoWatcher", seat: "p1", zone: "base" },
        { defId: "zeroUnit", seat: "p1", zone: "hand" },
      ]);
      const asked = play(state, "p1", ids[1]!);
      const decision = asked.pendingDecision!;
      expect(decision).toMatchObject({ seat: "p1", kind: "orderItems" });
      expect(decision.options).toHaveLength(2);
      expect(asked.chain.priority).toBeNull();

      const answer = order.map((abilityId) => triggerOf(asked, abilityId).id);
      const ordered = decide(asked, answer).state;
      expect(ordered.pendingTriggers).toEqual([]);
      expect(ordered.chain.items.map((item) => item.abilityId)).toEqual(order);
      expect(ordered.chain.items.every((item) => item.status === "finalized")).toBe(true);

      const done = passBoth(passBoth(ordered));
      expect(done.chain.items).toEqual([]);
      expect(done.players.p1.points).toBe(points);
    },
  );

  it("triggers of p1 and p2 on the same event, on p1's turn: p1's go on the chain first (383.3.d.1)", () => {
    const { state, ids } = setup([
      { defId: "watcher", seat: "p2", zone: "base" },
      { defId: "watcher", seat: "p1", zone: "base" },
      { defId: "zeroUnit", seat: "p1", zone: "hand" },
    ]);
    const after = play(state, "p1", ids[2]!);
    expect(after.pendingDecision).toBeNull();
    expect(after.chain.items.map((item) => [item.controller, item.sourceId])).toEqual([
      ["p1", ids[1]],
      ["p2", ids[0]],
    ]);
    // The newest (p2's) resolves first; its controller gains Priority (340.4).
    expect(after.chain.priority).toBe("p2");
  });
});

describe('"you may" and the cost at the start (383.3.a–b, 405.2)', () => {
  const withEnergy = (energy: number) =>
    setup([{ defId: "mayPay", seat: "p1", zone: "hand" }], (draft) => {
      draft.runePools.p1.energy = energy;
    });

  it("declining to pay removes the trigger, with no Counter", () => {
    const { state, ids } = withEnergy(1);
    const hand = state.players.p1.hand.length;
    const asked = play(state, "p1", ids[0]!);
    expect(asked.pendingDecision).toMatchObject({ seat: "p1", kind: "yesNo" });
    expect(asked.pendingDecision!.options).toEqual([true, false]);
    expect(asked.chain.items).toHaveLength(1);
    expect(asked.chain.items[0]).toMatchObject({ origin: "triggered", status: "pending" });

    const { state: declined, events } = decide(asked, false);
    expect(declined.chain.items).toEqual([]);
    expect(declined.chain.priority).toBe("p1");
    expect(declined.runePools.p1.energy).toBe(1);
    expect(declined.players.p1.hand).toHaveLength(hand - 1);
    expect(events.map((e) => e.kind)).not.toContain("drew");
    expect(events.some((e) => /counter/i.test(e.kind))).toBe(false);
    const reasons = events.flatMap((e) => (e.kind === "cleanup" ? e.reasons : []));
    expect(reasons).toContain("chainItemRemoved");
  });

  it("accepting pays the base cost, finalizes the trigger and draws after two passes", () => {
    const { state, ids } = withEnergy(1);
    const hand = state.players.p1.hand.length;
    const accepted = decide(play(state, "p1", ids[0]!), true).state;
    expect(accepted.runePools.p1.energy).toBe(0);
    expect(accepted.chain.items[0]).toMatchObject({ origin: "triggered", status: "finalized" });
    expect(passBoth(accepted).players.p1.hand).toHaveLength(hand);
  });

  it("a cost that cannot be paid leaves only declining", () => {
    const { state, ids } = withEnergy(0);
    const asked = play(state, "p1", ids[0]!);
    expect(asked.pendingDecision!.options).toEqual([false]);
    expect(() => decide(asked, true)).toThrow();
  });
});

describe('limits per turn (383.3.e, 386): "once each turn, when you draw"', () => {
  it("triggers on the first draw, not the second of the same turn, and again on the next turn", () => {
    const { state, ids } = setup([
      { defId: "drawOnce", seat: "p1", zone: "base" },
      { defId: "drawSpell", seat: "p1", zone: "hand" },
      { defId: "drawSpell", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p1", zone: "mainDeck" },
      { defId: "unit", seat: "p1", zone: "mainDeck" },
    ]);
    const [watcher, first, second] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];

    // First draw: the trigger goes on the chain once the spell resolved.
    const drewOnce = passBoth(play(state, "p1", first));
    expect(drewOnce.chain.items).toHaveLength(1);
    expect(drewOnce.chain.items[0]).toMatchObject({ abilityId: "onDraw", sourceId: watcher });
    const resolved = passBoth(drewOnce);
    expect(resolved.players.p1.points).toBe(1);

    // Second draw, same turn: nothing triggers.
    const drewTwice = passBoth(play(resolved, "p1", second));
    expect(drewTwice.chain.items).toEqual([]);
    expect(drewTwice.pendingTriggers).toEqual([]);
    expect(drewTwice.players.p1.points).toBe(1);

    // p2's turn: p2 draws, which is not "you" for p1's unit.
    const p2Turn = apply(drewTwice, { type: "endTurn", seat: "p1" });
    expect(p2Turn.turn.turnPlayer).toBe("p2");
    expect(p2Turn.chain.items).toEqual([]);

    // p1's next turn: the Draw Phase draw triggers again.
    const p1Turn = apply(p2Turn, { type: "endTurn", seat: "p2" });
    expect(p1Turn.turn.turnPlayer).toBe("p1");
    expect(p1Turn.chain.items).toHaveLength(1);
    expect(p1Turn.chain.items[0]).toMatchObject({ abilityId: "onDraw", sourceId: watcher });
  });
});

describe("events of the turn walk", () => {
  it("a phaseStarted of the turn that ended is the ending player's, on the chain in that phase", () => {
    const { state, ids } = setup([{ defId: "endingWatcher", seat: "p1", zone: "base" }]);
    // p1 ends the turn: its Ending Phase starts and the trigger goes on the chain there.
    const ending = apply(state, { type: "endTurn", seat: "p1" });
    expect(ending.turn).toMatchObject({ turnPlayer: "p1", phase: "ending" });
    expect(ending.chain.items.map((item) => [item.sourceId, item.abilityId])).toEqual([
      [ids[0], "ending"],
    ]);
    // Resolved, the walk goes on to p2's Main Phase; p2's phases are not "your" phases.
    const after = passBoth(ending);
    expect(after.players.p1.points).toBe(1);
    expect(after.turn).toMatchObject({ turnPlayer: "p2", phase: "main" });
    expect(after.chain.items).toEqual([]);
  });
});

describe("the engine's own events", () => {
  it("never trigger, and the script schema rejects them", () => {
    const { state, ids } = setup([
      { defId: "cleanupWatcher", seat: "p1", zone: "base" },
      { defId: "zeroUnit", seat: "p1", zone: "hand" },
    ]);
    const after = play(state, "p1", ids[1]!);
    expect(after.chain.items).toEqual([]);
    expect(after.pendingTriggers).toEqual([]);
    const parsed = abilitySchema.safeParse(DEFS.cleanupWatcher!.abilities![0]);
    expect(parsed.success).toBe(false);
  });
});

describe("look-back (383.2.c.3)", () => {
  it('"when a friendly unit dies" on a unit that dies with another sees both deaths', () => {
    const { state, ids } = setup(
      [
        { defId: "deathWatcher", seat: "p1", zone: "base" },
        { defId: "unit", seat: "p1", zone: "base" },
      ],
      (draft, added) => {
        for (const id of added) draft.cards[id]!.damage = 3;
      },
    );
    const [watcher, other] = ids as [CardInstanceId, CardInstanceId];
    let events: GameEvent[] = [];
    const after = produce(state, (draft) => {
      markCleanup(draft, "statusChange");
      events = settleChain(draft, { defs: DEFS, rules: RULES });
    });
    const killed = events.filter((e) => e.kind === "unitKilled").map((e) => e.unit);
    expect(killed.sort()).toEqual([watcher, other].sort());
    // Both deaths trigger the dead unit's ability: p1 orders the two.
    expect(after.pendingTriggers.map((t) => [t.sourceId, t.abilityId])).toEqual([
      [watcher, "onDeath"],
      [watcher, "onDeath"],
    ]);
    expect(after.pendingDecision).toMatchObject({ seat: "p1", kind: "orderItems" });
  });

  it("without the state before the event, a unit that left the board sees nothing", () => {
    const { state, ids } = setup([{ defId: "deathWatcher", seat: "p1", zone: "base" }]);
    const [watcher] = ids as [CardInstanceId];
    const killed: GameEvent = {
      kind: "unitKilled",
      unit: watcher,
      owner: "p1",
      trashId: cardInstanceId("gone"),
      cause: "lethal",
      attributedTo: null,
    };
    const after = produce(state, (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== watcher);
      delete draft.cards[watcher];
    });
    expect(collectTriggers(after, [killed], DEFS)).toEqual([]);
    expect(collectTriggers(after, [killed], DEFS, { before: state })).toEqual([
      { controller: "p1", sourceId: watcher, defId: "deathWatcher", abilityId: "onDeath" },
    ]);
  });
});

describe("events of #22, forged", () => {
  const atBattlefield = (defId: string) =>
    setup([], (draft) => {
      const id = cardInstanceId(`c${draft.nextInstance}`);
      draft.nextInstance += 1;
      draft.cards[id] = {
        id,
        defId,
        owner: "p1",
        controller: "p1",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.battlefields[0]!.units.push(id);
      draft.battlefields[0]!.controller = "p1";
    });

  it('scored { method: "conquer" } triggers "When I conquer"; a Hold does not', () => {
    const { state } = atBattlefield("conqueror");
    const bf = state.battlefields[0]!;
    const unit = bf.units[0]!;
    const scored = (method: "conquer" | "hold", seat: Seat = "p1"): GameEvent => ({
      kind: "scored",
      seat,
      battlefield: bf.card,
      method,
    });
    expect(collectTriggers(state, [scored("conquer")], DEFS)).toEqual([
      {
        controller: "p1",
        sourceId: unit,
        defId: "conqueror",
        abilityId: "onConquer",
        eventBattlefield: bf.card,
      },
    ]);
    expect(collectTriggers(state, [scored("hold")], DEFS)).toEqual([]);
    expect(collectTriggers(state, [scored("conquer", "p2")], DEFS)).toEqual([]);

    // Through the chain: queued from the events, then put on it.
    const after = produce(state, (draft) => {
      settleChain(draft, {
        defs: DEFS,
        rules: RULES,
        prior: { events: [scored("conquer")], before: state },
      });
    });
    expect(after.chain.items).toHaveLength(1);
    expect(after.chain.items[0]).toMatchObject({
      abilityId: "onConquer",
      origin: "triggered",
      status: "finalized",
    });
  });

  it("combatStarted triggers an Attack Effect only on a unit designated Attacker (383.4.e)", () => {
    const { state } = atBattlefield("attacker");
    const bf = state.battlefields[0]!;
    const unit = bf.units[0]!;
    const started: GameEvent = {
      kind: "combatStarted",
      battlefield: bf.card,
      attacker: "p1",
      defender: "p2",
    };
    const inCombat = (designation: "attacker" | "defender") =>
      produce(state, (draft) => {
        draft.showdown = {
          battlefield: bf.card,
          kind: "combat",
          focus: "p1",
          focusPasses: [],
          combat: {
            attacker: "p1",
            defender: "p2",
            designations: { [unit]: designation },
            step: "showdown",
          },
        };
      });
    expect(collectTriggers(inCombat("attacker"), [started], DEFS)).toHaveLength(1);
    expect(collectTriggers(inCombat("defender"), [started], DEFS)).toEqual([]);
  });

  it.each<[string, (unit: CardInstanceId) => GameEvent]>([
    [
      "damageDealt",
      (unit) => ({
        kind: "damageDealt",
        target: unit,
        amount: 1,
        source: null,
        responsible: "p2",
        combat: false,
      }),
    ],
    [
      "unitMoved",
      (unit) => ({
        kind: "unitMoved",
        unit,
        from: { kind: "base", seat: "p1" },
        to: { kind: "base", seat: "p1" },
        by: "p1",
      }),
    ],
  ])("%s concerns its unit: a self trigger matches it", (kind, event) => {
    const def = unitDef(`self-${kind}`, [
      {
        id: "self",
        kind: "triggered",
        trigger: { event: kind as GameEvent["kind"], filter: { self: true } },
        effect: counter(1),
      },
    ]);
    const defs = { ...DEFS, [def.id]: def };
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p1", zone: "base" },
    ]);
    const mine = produce(state, (draft) => {
      draft.cards[ids[0]!]!.defId = def.id;
    });
    expect(collectTriggers(mine, [event(ids[0]!)], defs)).toHaveLength(1);
    expect(collectTriggers(mine, [event(ids[1]!)], defs)).toEqual([]);
  });
});

describe("triggers during a resolution (402.2)", () => {
  it("a trigger from a spell's effect goes on the chain only after the spell finished resolving", () => {
    const { state, ids } = setup([
      { defId: "drawEach", seat: "p1", zone: "base" },
      { defId: "drawThenMay", seat: "p1", zone: "hand" },
    ]);
    const [watcher, spell] = ids as [CardInstanceId, CardInstanceId];
    // The spell drew, then stopped on its "you may": still resolving.
    const midway = passBoth(play(state, "p1", spell));
    expect(midway.resolving).toBe(true);
    expect(midway.pendingDecision).toMatchObject({ seat: "p1", kind: "yesNo" });
    expect(midway.pendingTriggers.map((t) => t.sourceId)).toEqual([watcher]);
    expect(midway.chain.items).toHaveLength(1);
    expect(midway.chain.items[0]!.kind).toBe("card");

    const after = decide(midway, false).state;
    expect(after.resolving).toBe(false);
    expect(after.pendingTriggers).toEqual([]);
    expect(after.chain.items).toHaveLength(1);
    expect(after.chain.items[0]).toMatchObject({
      kind: "ability",
      origin: "triggered",
      sourceId: watcher,
      status: "finalized",
    });
  });
});

describe("script schema", () => {
  it("accepts a trigger's player, method, may and cost, and rejects unknown fields", () => {
    const triggered = {
      id: "t",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { energy: 1 },
      effect: leaf("drawLater"),
    };
    expect(abilitySchema.safeParse(triggered).success).toBe(true);
    expect(abilitySchema.safeParse({ ...triggered, optional: false }).success).toBe(false);
    expect(
      abilitySchema.safeParse({ ...triggered, trigger: { event: "drew", when: "now" } }).success,
    ).toBe(false);
  });
});
