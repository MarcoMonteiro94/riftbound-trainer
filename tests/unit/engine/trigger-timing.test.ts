import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  hashState,
  isIllegalIntentError,
  legalIntents,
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
  TURN_HOOKS,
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

const counter = (digit: number): Step =>
  ({ kind: "testCounter", digit }) satisfies TestCounterStep as unknown as Step;

const unitDef = (id: string, abilities: readonly Ability[]): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
  abilities,
});

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  // "When you play me, you may pay [1] to draw 1." (here: count 1)
  mayPay: unitDef("mayPay", [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
      effect: counter(1),
    },
  ]),
  // "When you play me, you may pay [fury] to …": Power from a recycled rune.
  mayPayPower: unitDef("mayPayPower", [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: counter(2),
    },
  ]),
  // "At the end of your turn, …" (317.1.a).
  endOfTurn: unitDef("endOfTurn", [
    {
      id: "atEnd",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: counter(1),
    },
  ]),
  // "At the end of your turn, you may …": a decision in the middle of the walk.
  mayAtEnd: unitDef("mayAtEnd", [
    {
      id: "atEnd",
      kind: "triggered",
      optional: true,
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: counter(3),
    },
  ]),
  // "At the start of your Beginning Phase, …" (315.2.a.1).
  atBeginning: unitDef("atBeginning", [
    {
      id: "atStart",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "beginning", player: "you" },
      effect: counter(4),
    },
  ]),
  // "Once each turn, when a phase starts, …": counts in the turn it triggers.
  oncePerPhase: unitDef("oncePerPhase", [
    {
      id: "onPhase",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "phaseStarted" },
      effect: counter(5),
    },
  ]),
  // "Once each turn, when the Expiration Step starts, …" (317.2.f restarts it).
  atExpiration: unitDef("atExpiration", [
    {
      id: "atExpiration",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "stepStarted", step: "expiration" },
      effect: counter(6),
    },
  ]),
};

const RULES: EngineRules = engineRules({
  stepHandlers: { testCounter: testCounter as StepHandler },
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
    // Enough cards for a few turns of draws.
    for (const seat of ["p1", "p2"] as const) {
      for (let i = 0; i < 4; i += 1) {
        const id = cardInstanceId(`c${draft.nextInstance}`);
        draft.nextInstance += 1;
        draft.cards[id] = {
          id,
          defId: "unit",
          owner: seat,
          controller: seat,
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players[seat].mainDeck.push(id);
      }
    }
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
const pass = (state: GameState, seat: Seat) => apply(state, { type: "passPriority", seat });
const passBoth = (state: GameState) => {
  const first = state.chain.priority!;
  return pass(pass(state, first), first === "p1" ? "p2" : "p1");
};
const decideIntent = (state: GameState, answer: unknown, extra: object = {}): IntentInput =>
  ({
    type: "decide",
    seat: state.pendingDecision!.seat,
    decisionId: state.pendingDecision!.id,
    answer,
    ...extra,
  }) as IntentInput;
const decide = (state: GameState, answer: unknown, extra: object = {}) =>
  run(state, decideIntent(state, answer, extra));
const endTurn = (state: GameState) => run(state, { type: "endTurn", seat: state.turn.turnPlayer });

function rejection(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (isIllegalIntentError(error)) return error.code;
    throw error;
  }
  return undefined;
}

/** A ready Fury rune of `seat` in its Base. */
const runeInBase = (seat: Seat) => ({ defId: "rune", seat, zone: "base" as const });

/* ---------------------------------------------------------------- */
/*  1. A trigger's cost, paid by activating runes (430.3)           */
/* ---------------------------------------------------------------- */

describe("a trigger's cost paid by activating runes during its yesNo (430.3, 383.3.b)", () => {
  it("offers yes when only a rune can pay, and pays by exhausting it", () => {
    const { state, ids } = setup([{ defId: "mayPay", seat: "p1", zone: "hand" }, runeInBase("p1")]);
    const [card, rune] = ids as [CardInstanceId, CardInstanceId];
    const asked = apply(state, { type: "playCard", seat: "p1", cardId: card });
    expect(asked.runePools.p1.energy).toBe(0);
    expect(asked.pendingDecision).toMatchObject({ seat: "p1", kind: "yesNo" });
    expect(asked.pendingDecision!.options).toEqual([true, false]);
    // The cost is public (it is printed): the UI and bots pay from it.
    expect(asked.pendingDecision!.params).toMatchObject({ cost: { energy: 1, power: [] } });

    const { state: paid, events } = decide(asked, true, {
      payWith: [{ runeId: rune, ability: "exhaust" }],
    });
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "runeActivated", rune, ability: "exhaust" }),
    );
    expect(paid.cards[rune]!.exhausted).toBe(true);
    expect(paid.runePools.p1.energy).toBe(0);
    expect(paid.chain.items[0]).toMatchObject({ origin: "triggered", status: "finalized" });
    expect(passBoth(paid).players.p1.points).toBe(1);
  });

  it("pays Power by recycling a rune", () => {
    const { state, ids } = setup([
      { defId: "mayPayPower", seat: "p1", zone: "hand" },
      runeInBase("p1"),
    ]);
    const [card, rune] = ids as [CardInstanceId, CardInstanceId];
    const asked = apply(state, { type: "playCard", seat: "p1", cardId: card });
    expect(asked.pendingDecision!.options).toEqual([true, false]);
    const paid = decide(asked, true, { payWith: [{ runeId: rune, ability: "recycle" }] }).state;
    expect(paid.players.p1.base).not.toContain(rune);
    // A new object at the bottom of the Rune Deck (124, 417.1.b).
    expect(paid.players.p1.runeDeck).toHaveLength(asked.players.p1.runeDeck.length + 1);
    expect(paid.runePools.p1.power.fury).toBe(0);
    expect(passBoth(paid).players.p1.points).toBe(2);
  });

  it("legalIntents offers yes with the canonical payment", () => {
    const { state, ids } = setup([{ defId: "mayPay", seat: "p1", zone: "hand" }, runeInBase("p1")]);
    const asked = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    const decides = legalIntents(asked, "p1", DEFS, RULES).filter((i) => i.type === "decide");
    expect(decides).toEqual([
      decideIntent(asked, true, { payWith: [{ runeId: ids[1], ability: "exhaust" }] }),
      decideIntent(asked, false),
    ]);
  });

  it("rejects yes without enough resources, and runes with no cost to pay", () => {
    const { state, ids } = setup([{ defId: "mayPay", seat: "p1", zone: "hand" }, runeInBase("p1")]);
    const rune = ids[1]!;
    const asked = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    expect(rejection(() => decide(asked, true))).toBe("cannot_pay_cost");
    // Declining pays nothing: activating a rune is not part of it.
    expect(
      rejection(() => decide(asked, false, { payWith: [{ runeId: rune, ability: "exhaust" }] })),
    ).toBe("invalid_intent");
    // An exhausted rune cannot be activated again.
    const exhausted = produce(asked, (draft) => {
      draft.cards[rune]!.exhausted = true;
    });
    expect(
      rejection(() => decide(exhausted, true, { payWith: [{ runeId: rune, ability: "exhaust" }] })),
    ).toBe("card_exhausted");
  });

  it("still leaves only declining when neither the pool nor the runes can pay", () => {
    const { state, ids } = setup([{ defId: "mayPay", seat: "p1", zone: "hand" }]);
    const asked = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    expect(asked.pendingDecision!.options).toEqual([false]);
  });
});

/* ---------------------------------------------------------------- */
/*  2. Triggers of the turn walk                                    */
/* ---------------------------------------------------------------- */

describe("triggers of the turn walk go on the chain in the step they trigger in", () => {
  it('"at the end of turn" resolves in the Ending Step, before the next turn starts (317.1)', () => {
    const { state } = setup([{ defId: "endOfTurn", seat: "p1", zone: "base" }]);
    const { state: ending, events } = endTurn(state);
    // The walk stopped in p1's Ending Step with the trigger on the chain.
    expect(ending.turn).toMatchObject({
      number: 1,
      turnPlayer: "p1",
      phase: "ending",
      step: "ending",
    });
    expect(ending.chain.items).toHaveLength(1);
    expect(ending.chain.items[0]).toMatchObject({ abilityId: "atEnd", status: "finalized" });
    // 312.2.c: with a chain, its newest item's controller gets Priority.
    expect(ending.chain.priority).toBe("p1");
    expect(events.map((e) => e.kind)).not.toContain("turnStarted");
    expect(ending.players.p1.points).toBe(0);
    // Not the Main Phase: the turn cannot be ended again meanwhile.
    expect(rejection(() => endTurn(ending))).toBe("invalid_phase");

    const once = pass(ending, "p1");
    expect(once.turn.phase).toBe("ending");
    const { state: next, events: walked } = run(once, { type: "passPriority", seat: "p2" });
    expect(next.players.p1.points).toBe(1);
    // Then the walk goes on: the Expiration Step, then p2's turn to its Main Phase.
    expect(walked.map((e) => e.kind)).toContain("turnStarted");
    expect(next.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
    expect(next.chain).toEqual({ items: [], priority: "p2", passes: [] });
  });

  it('a "once each turn" trigger counts in the turn it triggered in, not the next one (383.3.e, 386.3)', () => {
    const { state, ids } = setup([{ defId: "oncePerPhase", seat: "p1", zone: "base" }]);
    const watcher = ids[0]!;
    // p1's Ending Phase starts: the trigger goes on the chain in turn 1.
    const ending = endTurn(state).state;
    expect(ending.turn).toMatchObject({ number: 1, phase: "ending" });
    expect(ending.chain.items.map((i) => i.abilityId)).toEqual(["onPhase"]);
    expect(ending.abilityUses).toEqual({ [`${watcher}:onPhase`]: 1 });

    // Resolved in turn 1; turn 2's first phase (Awaken) triggers it again.
    const awaken = passBoth(ending);
    expect(awaken.players.p1.points).toBe(5);
    expect(awaken.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "awaken" });
    expect(awaken.chain.items.map((i) => i.abilityId)).toEqual(["onPhase"]);
    expect(awaken.abilityUses).toEqual({ [`${watcher}:onPhase`]: 1 });

    // Turn 2's other phases do not: the use of turn 2 is spent.
    const main = passBoth(awaken);
    expect(main.players.p1.points).toBe(55);
    expect(main.turn).toMatchObject({ number: 2, phase: "main" });
    expect(main.chain.items).toEqual([]);
    expect(main.chain.priority).toBe("p2");
  });

  it('"at the start of your Beginning Phase" resolves before the Scoring Step (315.2.a.1)', () => {
    const { state } = setup([{ defId: "atBeginning", seat: "p2", zone: "base" }]);
    const beginning = endTurn(state).state;
    expect(beginning.turn).toMatchObject({
      number: 2,
      turnPlayer: "p2",
      phase: "beginning",
      step: "beginning",
    });
    expect(beginning.chain.items.map((i) => i.abilityId)).toEqual(["atStart"]);
    expect(beginning.chain.priority).toBe("p2");
    const { state: main, events } = run(pass(beginning, "p2"), {
      type: "passPriority",
      seat: "p1",
    });
    expect(main.players.p1.points).toBe(4);
    const steps = events.flatMap((e) => (e.kind === "stepStarted" ? [e.step] : []));
    expect(steps).toEqual(["scoring"]);
    expect(main.turn).toMatchObject({ phase: "main", turnPlayer: "p2" });
  });

  it("an item that went through FEPR in the Expiration Step restarts it (317.2.f)", () => {
    const { state } = setup([{ defId: "atExpiration", seat: "p1", zone: "base" }]);
    const isEndingCleanup = (e: GameEvent) => e.kind === "cleanup" && e.special === "ending";
    const { state: expiring, events: first } = endTurn(state);
    expect(expiring.turn).toMatchObject({ phase: "ending", step: "expiration" });
    expect(first.filter(isEndingCleanup)).toHaveLength(1);
    expect(expiring.chain.items.map((i) => i.abilityId)).toEqual(["atExpiration"]);

    const { state: next, events: restarted } = run(pass(expiring, "p1"), {
      type: "passPriority",
      seat: "p2",
    });
    // Restarted once (the limit keeps it from triggering again), then p2's turn.
    expect(restarted.filter(isEndingCleanup)).toHaveLength(1);
    const steps = restarted.flatMap((e) => (e.kind === "stepStarted" ? [e.step] : []));
    expect(steps[0]).toBe("expiration");
    expect(next.players.p1.points).toBe(6);
    expect(next.turn).toMatchObject({ number: 2, phase: "main" });
  });

  it("a decision during the walk is answered and the walk resumes (#23)", () => {
    const { state } = setup([{ defId: "mayAtEnd", seat: "p1", zone: "base" }]);
    const asked = endTurn(state).state;
    expect(asked.turn).toMatchObject({ number: 1, phase: "ending", step: "ending" });
    expect(asked.pendingDecision).toMatchObject({ seat: "p1", kind: "yesNo" });
    expect(asked.chain.priority).toBeNull();

    const declined = decide(asked, false).state;
    expect(declined.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
    expect(declined.chain.items).toEqual([]);

    const accepted = passBoth(decide(asked, true).state);
    expect(accepted.players.p1.points).toBe(3);
    expect(accepted.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
  });

  it("without triggers the walk still runs to the next Main Phase in one intent", () => {
    const { state } = setup([]);
    const next = endTurn(state).state;
    expect(next.turn).toEqual({
      number: 2,
      turnPlayer: "p2",
      firstPlayer: "p1",
      phase: "main",
      step: null,
      mulliganPending: { p1: false, p2: false },
      turnsStarted: { p1: 1, p2: 1 },
    });
  });

  it("replays deterministically, also from a JSON copy of a paused walk", () => {
    const { state } = setup([
      { defId: "oncePerPhase", seat: "p1", zone: "base" },
      { defId: "mayAtEnd", seat: "p1", zone: "base" },
      { defId: "mayPay", seat: "p2", zone: "hand" },
      runeInBase("p2"),
    ]);
    const script = (start: GameState): GameState => {
      let s = endTurn(start).state;
      // p1 orders their two triggers, then answers the "may" in finalization.
      while (s.turn.number === 1 || s.chain.items.length > 0 || s.pendingDecision !== null) {
        if (s.pendingDecision !== null) {
          const options = s.pendingDecision.options;
          s = decide(s, s.pendingDecision.kind === "yesNo" ? true : options).state;
        } else {
          s = passBoth(s);
        }
      }
      return s;
    };
    const a = script(state);
    const b = script(state);
    expect(hashState(a)).toBe(hashState(b));

    // Paused in the Ending Step, through JSON, then on: the same state.
    const paused = endTurn(state).state;
    const copy = JSON.parse(JSON.stringify(paused)) as GameState;
    expect(hashState(copy)).toBe(hashState(paused));
    const fromCopy = decide(copy, copy.pendingDecision!.options).state;
    const fromPaused = decide(paused, paused.pendingDecision!.options).state;
    expect(hashState(fromCopy)).toBe(hashState(fromPaused));
    expect(a.turn).toMatchObject({ number: 2, phase: "main" });
  });
});

describe("a Showdown opened during the turn walk", () => {
  const originalHooks = { ...TURN_HOOKS };
  afterEach(() => {
    Object.assign(TURN_HOOKS, originalHooks);
  });

  it("is played before the walk goes on (335)", () => {
    // p2's unit arrives at the empty battlefield in p2's Beginning Step.
    TURN_HOOKS.beginningStepEffects = (draft) => {
      const unit = draft.players.p2.base.pop()!;
      draft.battlefields[0]!.units.push(unit);
      draft.battlefields[0]!.contestedBy = "p2";
    };
    const { state } = setup([]);
    const { state: paused, events } = endTurn(state);
    expect(events.map((e) => e.kind)).toContain("showdownStarted");
    expect(paused.showdown).not.toBeNull();
    expect(paused.turn).toMatchObject({ number: 2, phase: "beginning" });
    expect(paused.turn.walk).toBeDefined();
    expect(paused.chain.priority).toBe(paused.showdown!.focus);

    let s = paused;
    while (s.showdown !== null) s = apply(s, { type: "passFocus", seat: s.showdown.focus! });
    expect(s.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
    expect(s.chain.priority).toBe("p2");
  });
});

describe("script schema", () => {
  it("accepts a trigger's phase and step, and rejects an unknown step or the Expiration Step", () => {
    const ability = {
      id: "atEnd",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: leaf("drawLater"),
    };
    expect(abilitySchema.safeParse(ability).success).toBe(true);
    const phase = { ...ability, trigger: { event: "phaseStarted", phase: "beginning" } };
    expect(abilitySchema.safeParse(phase).success).toBe(true);
    const bad = { ...ability, trigger: { event: "stepStarted", step: "lunch" } };
    expect(abilitySchema.safeParse(bad).success).toBe(false);
    const expiration = { ...ability, trigger: { event: "stepStarted", step: "expiration" } };
    expect(abilitySchema.safeParse(expiration).success).toBe(false);
  });
});
