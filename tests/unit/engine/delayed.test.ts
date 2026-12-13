import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  activeEffects,
  applyIntent,
  cardInstanceId,
  engineRules,
  getMight,
  hasKeyword,
  IllegalIntentError,
  killUnits,
  runSteps,
  type CardDefinitionMap,
  type CardInstanceId,
  type DelayedAbility,
  type ExecutorFrame,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
  type Step,
  type StepHandler,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fixtures                                                        */
/* ---------------------------------------------------------------- */

/** Kills the unit with the given id (a test stand-in for "kill a unit"). */
interface TestKillStep {
  readonly kind: "testKill";
  readonly unit: string;
}

const testKill: StepHandler<TestKillStep> = {
  run: (draft, step, env) => {
    const unit = cardInstanceId(step.unit);
    killUnits(
      draft,
      [unit],
      { cause: "instruction", attributedTo: env.frame.source, rules: env.ctx.rules },
      env.ctx.events,
    );
    return { did: true };
  },
};

const kill = (unit: CardInstanceId): Step =>
  ({ kind: "testKill", unit }) satisfies TestKillStep as unknown as Step;

const RULES = engineRules({ stepHandlers: { testKill: testKill as StepHandler } });

const spellDef = (id: string, effect: Step) => ({
  id,
  name: id,
  type: "spell" as const,
  domains: ["fury" as const],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

const DRAW_1: Step = { kind: "draw", amount: 1 };

/** "At the start of your next turn, draw 1." */
const NEXT_TURN_DRAW: DelayedAbility = {
  window: { duration: "untilYourNextTurn", once: true },
  ability: {
    id: "nextTurn",
    kind: "triggered",
    trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
    effect: DRAW_1,
  },
};

/** "The next time a friendly unit dies this turn, draw 1." */
const NEXT_DEATH_DRAW: DelayedAbility = {
  window: { duration: "thisTurn", once: true },
  ability: {
    id: "nextDeath",
    kind: "triggered",
    trigger: { event: "unitKilled", filter: { type: "unit", controller: "friendly" } },
    effect: DRAW_1,
  },
};

/** "This turn, your cards cost [1] more." (a Delayed Passive, 391.4) */
const SPELLS_COST_MORE: DelayedAbility = {
  window: { duration: "thisTurn" },
  ability: {
    id: "costMore",
    kind: "passive",
    effects: [
      {
        // A cost modifier on the seat applies to every card it plays (`costs.ts`).
        affects: { player: "you" },
        op: { kind: "modifyCost", energy: 1 },
        duration: "thisTurn",
      },
    ],
  },
};

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  nextTurnDraw: spellDef("nextTurnDraw", { kind: "createDelayed", delayed: NEXT_TURN_DRAW }),
  nextDeathDraw: spellDef("nextDeathDraw", { kind: "createDelayed", delayed: NEXT_DEATH_DRAW }),
  costMore: spellDef("costMore", { kind: "createDelayed", delayed: SPELLS_COST_MORE }),
};

type Zone = "hand" | "base" | "banishment";

/** makeState with no unit in p2's base, then these cards added. p1 holds Priority. */
function setup(
  cards: readonly { defId: string; seat: Seat; zone: Zone }[],
  defs: CardDefinitionMap = DEFS,
): { state: GameState; ids: CardInstanceId[]; defs: CardDefinitionMap } {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const id of draft.players.p2.base) delete draft.cards[id];
    draft.players.p2.base = [];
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
    // Enough cards to walk a few turns without burning out (deck order: c50…).
    for (const seat of ["p1", "p2"] as const) {
      for (let i = 0; i < 4; i += 1) {
        const id = cardInstanceId(`c${seat === "p1" ? 50 + i : 60 + i}`);
        draft.cards[id] = {
          ...draft.cards[draft.players[seat].hand[0]!]!,
          id,
          owner: seat,
          controller: seat,
        };
        draft.players[seat].mainDeck.push(id);
      }
    }
  });
  return { state, ids, defs };
}

const run = (state: GameState, intent: IntentInput, defs: CardDefinitionMap = DEFS) =>
  applyIntent(state, intent, defs, RULES).state;
const pass = (state: GameState, defs: CardDefinitionMap = DEFS) =>
  run(state, { type: "passPriority", seat: state.chain.priority! }, defs);

/** Both players pass until the chain is empty (nothing in this file asks a decision). */
function settle(state: GameState, defs: CardDefinitionMap = DEFS): GameState {
  let next = state;
  for (let guard = 0; next.chain.items.length > 0; guard += 1) {
    if (guard > 50) throw new Error("the chain did not empty");
    if (next.pendingDecision !== null) throw new Error("unexpected decision");
    next = pass(next, defs);
  }
  return next;
}

/** `seat` plays `cardId` and the chain resolves. */
function cast(state: GameState, cardId: CardInstanceId, seat: Seat = "p1"): GameState {
  return settle(run(state, { type: "playCard", seat, cardId }));
}

/** The Turn Player ends the turn; the walk runs to the next Main Phase. */
function endTurn(state: GameState, defs: CardDefinitionMap = DEFS): GameState {
  let next = run(state, { type: "endTurn", seat: state.turn.turnPlayer }, defs);
  for (let guard = 0; next.turn.phase !== "main" || next.chain.items.length > 0; guard += 1) {
    if (guard > 50) throw new Error("the turn walk did not reach the Main Phase");
    next = pass(next, defs);
  }
  return next;
}

/** Run `steps` for `frame` on a copy of `state`. */
function runOn(
  state: GameState,
  steps: readonly Step[],
  frame: Partial<ExecutorFrame> & Pick<ExecutorFrame, "source">,
  defs: CardDefinitionMap = DEFS,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const next = produce(state, (draft: Draft<GameState>) => {
    runSteps(draft, { controller: "p1", bindings: {}, targets: {}, modes: [], ...frame }, steps, {
      defs,
      events,
      rules: RULES,
    });
  });
  return { state: next, events };
}

const assault = (state: GameState, id: CardInstanceId, defs: CardDefinitionMap = DEFS) =>
  hasKeyword(state, defs, id, "assault", RULES.effectProviders);

/* ---------------------------------------------------------------- */
/*  Durations of stored effects (801.3.a.2, 317.2.c)                */
/* ---------------------------------------------------------------- */

describe("effect durations: untilEndOfNextTurn, whileSourceOnBoard, untilYourNextTurn", () => {
  it("grantKeyword Assault untilEndOfNextTurn survives this turn's end and goes at the next one's", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const unit = ids[0]!;
    const granted = runOn(
      state,
      [
        {
          kind: "grantKeyword",
          target: "self",
          keyword: "assault",
          duration: "untilEndOfNextTurn",
        },
      ],
      { source: unit },
    ).state;
    expect(assault(granted, unit)).toBe(true);
    expect(granted.effects[0]).toMatchObject({ duration: "untilEndOfNextTurn", endsAfterTurn: 2 });

    const turn2 = endTurn(granted);
    expect(turn2.turn).toMatchObject({ number: 2, turnPlayer: "p2" });
    expect(assault(turn2, unit)).toBe(true);

    const turn3 = endTurn(turn2);
    expect(turn3.turn).toMatchObject({ number: 3, turnPlayer: "p1" });
    expect(assault(turn3, unit)).toBe(false);
    expect(turn3.effects).toEqual([]);
  });

  it("a thisTurn grant goes at this turn's end (unchanged)", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const unit = ids[0]!;
    const granted = runOn(
      state,
      [{ kind: "grantKeyword", target: "self", keyword: "assault", duration: "thisTurn" }],
      { source: unit },
    ).state;
    expect(assault(endTurn(granted), unit)).toBe(false);
  });

  it("whileSourceOnBoard: the grant goes when its source dies, not before", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p1", zone: "base" },
      {
        defId: "killer",
        seat: "p1",
        zone: "hand",
      },
    ]);
    const [source, target] = [ids[0]!, ids[1]!];
    const defs: CardDefinitionMap = { ...DEFS, killer: spellDef("killer", kill(source)) };
    const granted = runOn(
      state,
      [
        {
          kind: "grantKeyword",
          target: { type: "unit", self: false, controller: "friendly", location: "base" },
          keyword: "assault",
          duration: "whileSourceOnBoard",
        },
      ],
      { source },
      defs,
    ).state;
    expect(assault(granted, target, defs)).toBe(true);
    // It lasts across turns while the source stays.
    const later = endTurn(endTurn(granted, defs), defs);
    expect(assault(later, target, defs)).toBe(true);

    const afterKill = settle(
      run(later, { type: "playCard", seat: "p1", cardId: ids[2]! }, defs),
      defs,
    );
    expect(afterKill.cards[source]).toBeUndefined();
    expect(assault(afterKill, target, defs)).toBe(false);
    expect(afterKill.effects).toEqual([]);
  });

  it("whileSourceOnBoard from a legend lasts while the legend is in its Legend Zone", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const legend = cardInstanceId("c70");
    const withLegend = produce(state, (draft: Draft<GameState>) => {
      draft.cards[legend] = { ...draft.cards[ids[0]!]!, id: legend };
      draft.players.p1.legendZone.push(legend);
    });
    const granted = runOn(
      withLegend,
      [
        {
          kind: "grantKeyword",
          target: { type: "unit", controller: "friendly" },
          keyword: "assault",
          duration: "whileSourceOnBoard",
        },
      ],
      { source: legend },
    ).state;
    expect(assault(granted, ids[0]!)).toBe(true);
    expect(assault(endTurn(granted), ids[0]!)).toBe(true);
  });

  it("whileSourceOnBoard from a source off the board is not created", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "nextDeathDraw", seat: "p1", zone: "hand" },
    ]);
    const { state: next } = runOn(
      state,
      [
        {
          kind: "giveMight",
          target: { type: "unit", controller: "friendly" },
          amount: 2,
          duration: "whileSourceOnBoard",
        },
      ],
      { source: ids[1]! },
    );
    expect(next.effects).toEqual([]);
  });

  it("untilYourNextTurn lasts through the controller's next turn (Duel)", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const unit = ids[0]!;
    // Given on p2's turn by p1's unit: p1's next turn is the next one.
    const onP2Turn = endTurn(state);
    const granted = runOn(
      onP2Turn,
      [{ kind: "grantKeyword", target: "self", keyword: "assault", duration: "untilYourNextTurn" }],
      { source: unit },
    ).state;
    expect(granted.effects[0]?.endsAfterTurn).toBe(3);
    const turn3 = endTurn(granted);
    expect(assault(turn3, unit)).toBe(true);
    expect(assault(endTurn(turn3), unit)).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  424.1.a.2: Stun ends in step 3d                                 */
/* ---------------------------------------------------------------- */

describe("Stun ends in the Ending Special Cleanup (424.1.a.2)", () => {
  it("a stunned unit is no longer stunned in the next turn", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const unit = ids[0]!;
    const stunned = runOn(state, [{ kind: "stun", target: "self" }], { source: unit }).state;
    expect(stunned.cards[unit]!.stunned).toBe(true);
    expect(endTurn(stunned).cards[unit]!.stunned).toBeUndefined();
  });
});

/* ---------------------------------------------------------------- */
/*  Delayed Triggers (391.2, 393)                                   */
/* ---------------------------------------------------------------- */

describe("Delayed Triggers (391.2, 393)", () => {
  it('"At the start of your next turn, draw 1" fires in the controller\'s next Beginning, with the spell in the trash', () => {
    const { state, ids } = setup([{ defId: "nextTurnDraw", seat: "p1", zone: "hand" }]);
    const spell = ids[0]!;
    const resolved = cast(state, spell);
    expect(resolved.players.p1.trash).toHaveLength(1);
    expect(resolved.cards[spell]).toBeUndefined();
    expect(resolved.delayed).toHaveLength(1);
    // Its source is the spell as it was played (on the chain), gone since (393).
    expect(resolved.cards[resolved.delayed[0]!.sourceId]).toBeUndefined();
    expect(resolved.delayed[0]).toMatchObject({
      defId: "nextTurnDraw",
      controller: "p1",
      once: true,
      endsAfterTurn: 3,
    });

    // p2's turn: nothing for p1.
    const turn2 = endTurn(resolved);
    const handBefore = turn2.players.p1.hand.length;
    expect(turn2.delayed).toHaveLength(1);

    // p1's next turn: the Draw Phase draws 1 and the delayed trigger 1 more.
    const turn3 = endTurn(turn2);
    expect(turn3.turn).toMatchObject({ number: 3, turnPlayer: "p1" });
    expect(turn3.players.p1.hand.length).toBe(handBefore + 2);
    expect(turn3.delayed).toEqual([]);
  });

  it('"The next time a friendly unit dies this turn, draw 1" fires once and ends', () => {
    const { state, ids } = setup([
      { defId: "nextDeathDraw", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "killA", seat: "p1", zone: "hand" },
      { defId: "killB", seat: "p1", zone: "hand" },
    ]);
    const defs: CardDefinitionMap = {
      ...DEFS,
      killA: spellDef("killA", kill(ids[1]!)),
      killB: spellDef("killB", kill(ids[2]!)),
    };
    const play = (s: GameState, cardId: CardInstanceId) =>
      settle(run(s, { type: "playCard", seat: "p1", cardId }, defs), defs);

    const armed = play(state, ids[0]!);
    expect(armed.delayed).toHaveLength(1);
    const handArmed = armed.players.p1.hand.length;

    const first = play(armed, ids[3]!);
    expect(first.cards[ids[1]!]).toBeUndefined();
    // killA left the hand (-1) and the trigger drew 1 (+1).
    expect(first.players.p1.hand.length).toBe(handArmed);
    expect(first.delayed).toEqual([]);

    const second = play(first, ids[4]!);
    expect(second.cards[ids[2]!]).toBeUndefined();
    expect(second.players.p1.hand.length).toBe(handArmed - 1);
  });

  it("an enemy unit dying does not fire it", () => {
    const { state, ids } = setup([
      { defId: "nextDeathDraw", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "killEnemy", seat: "p1", zone: "hand" },
    ]);
    const defs: CardDefinitionMap = { ...DEFS, killEnemy: spellDef("killEnemy", kill(ids[1]!)) };
    const armed = settle(run(state, { type: "playCard", seat: "p1", cardId: ids[0]! }, defs), defs);
    const after = settle(run(armed, { type: "playCard", seat: "p1", cardId: ids[2]! }, defs), defs);
    expect(after.cards[ids[1]!]).toBeUndefined();
    expect(after.delayed).toHaveLength(1);
    expect(after.players.p1.hand.length).toBe(armed.players.p1.hand.length - 1);
  });

  it("if no friendly unit dies, it ends in the Expiration Step", () => {
    const { state, ids } = setup([{ defId: "nextDeathDraw", seat: "p1", zone: "hand" }]);
    const armed = cast(state, ids[0]!);
    expect(armed.delayed).toHaveLength(1);
    expect(endTurn(armed).delayed).toEqual([]);
  });

  it("reads what the creating effect bound when it was created (359.3.f.3.a)", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p1", zone: "base" },
    ]);
    const [watched, other] = [ids[0]!, ids[1]!];
    // "Choose a friendly unit. When it dies this turn, draw 1."
    const { state: armed } = runOn(
      state,
      [
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              id: "whenItDies",
              kind: "triggered",
              trigger: { event: "unitKilled", filter: { in: { bound: "it" } } },
              effect: DRAW_1,
            },
          },
        },
      ],
      { source: other, targets: { it: [watched] } },
    );
    expect(armed.delayed[0]!.bindings).toEqual({ it: [watched] });

    const withSpells = produce(armed, (draft: Draft<GameState>) => {
      for (const [n, defId] of [
        [90, "killOther"],
        [91, "killWatched"],
      ] as const) {
        const id = cardInstanceId(`c${n}`);
        draft.cards[id] = { ...draft.cards[watched]!, id, defId };
        draft.players.p1.hand.push(id);
      }
    });
    const defs: CardDefinitionMap = {
      ...DEFS,
      killOther: spellDef("killOther", kill(other)),
      killWatched: spellDef("killWatched", kill(watched)),
    };
    const play = (s: GameState, cardId: string) =>
      settle(run(s, { type: "playCard", seat: "p1", cardId: cardInstanceId(cardId) }, defs), defs);
    const hand = withSpells.players.p1.hand.length;

    const otherDied = play(withSpells, "c90");
    expect(otherDied.players.p1.hand.length).toBe(hand - 1);
    expect(otherDied.delayed).toHaveLength(1);

    const watchedDied = play(otherDied, "c91");
    // c91 left the hand, the trigger drew 1: not once, so it stays until the turn ends.
    expect(watchedDied.players.p1.hand.length).toBe(hand - 1);
    expect(watchedDied.delayed).toHaveLength(1);
  });
});

describe("Delayed Triggers: their creation", () => {
  it('a unit\'s "when I die" creates one even though it left the board (393)', () => {
    const { state, ids } = setup([
      { defId: "lastWish", seat: "p1", zone: "base" },
      { defId: "killWish", seat: "p1", zone: "hand" },
    ]);
    const defs: CardDefinitionMap = {
      ...DEFS,
      /** "When I die, at the start of your next turn, draw 1." */
      lastWish: {
        ...BASE_DEFS.unit!,
        id: "lastWish",
        abilities: [
          {
            id: "wish",
            kind: "triggered",
            trigger: { event: "unitKilled", filter: { self: true } },
            effect: { kind: "createDelayed", delayed: NEXT_TURN_DRAW },
          },
        ],
      },
      killWish: spellDef("killWish", kill(ids[0]!)),
    };
    const died = settle(run(state, { type: "playCard", seat: "p1", cardId: ids[1]! }, defs), defs);
    expect(died.cards[ids[0]!]).toBeUndefined();
    expect(died.delayed).toHaveLength(1);
    expect(died.delayed[0]).toMatchObject({ sourceId: ids[0]!, defId: "lastWish" });

    const turn2 = endTurn(died, defs);
    const hand = turn2.players.p1.hand.length;
    const turn3 = endTurn(turn2, defs);
    expect(turn3.players.p1.hand.length).toBe(hand + 2);
    expect(turn3.delayed).toEqual([]);
  });

  it("does not see the events that came before it in the same resolution", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "killThenArm", seat: "p1", zone: "hand" },
    ]);
    const defs: CardDefinitionMap = {
      ...DEFS,
      /** "Kill a friendly unit. The next time a friendly unit dies this turn, draw 1." */
      killThenArm: spellDef("killThenArm", {
        kind: "sequence",
        steps: [kill(ids[0]!), { kind: "createDelayed", delayed: NEXT_DEATH_DRAW }],
      }),
    };
    const hand = state.players.p1.hand.length;
    const after = settle(run(state, { type: "playCard", seat: "p1", cardId: ids[1]! }, defs), defs);
    expect(after.cards[ids[0]!]).toBeUndefined();
    expect(after.players.p1.hand.length).toBe(hand - 1);
    expect(after.delayed).toHaveLength(1);
    expect(after.delayed[0]!.fresh).toBeUndefined();
  });
});

/* ---------------------------------------------------------------- */
/*  359.3.e.16: a window that already ended                         */
/* ---------------------------------------------------------------- */

describe("a Delayed Ability whose window already ended is not created (359.3.e.16)", () => {
  const inExpirationStep = (state: GameState) =>
    produce(state, (draft: Draft<GameState>) => {
      draft.turn.phase = "ending";
      draft.turn.step = "expiration";
    });

  it('"this turn" after this turn\'s Ending Special Cleanup: not created, not done', () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const { state: next } = runOn(
      inExpirationStep(state),
      [
        { kind: "createDelayed", delayed: NEXT_DEATH_DRAW },
        { kind: "ifYouDid", then: DRAW_1 },
      ] as Step[],
      { source: ids[0]! },
    );
    expect(next.delayed).toEqual([]);
    expect(next.players.p1.hand).toEqual(state.players.p1.hand);
  });

  it("a window of later turns is still created then", () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const { state: next } = runOn(
      inExpirationStep(state),
      [{ kind: "createDelayed", delayed: NEXT_TURN_DRAW }],
      { source: ids[0]! },
    );
    expect(next.delayed).toHaveLength(1);
  });
});

/* ---------------------------------------------------------------- */
/*  Delayed Passives (391.4)                                        */
/* ---------------------------------------------------------------- */

describe("Delayed Passives (391.4)", () => {
  it('"This turn, your cards cost [1] more" applies to the next play, and ends with the turn', () => {
    const { state, ids } = setup([
      { defId: "costMore", seat: "p1", zone: "hand" },
      { defId: "nextDeathDraw", seat: "p1", zone: "hand" },
    ]);
    // Without it, the 0-cost spell can be played with no Energy.
    expect(() =>
      applyIntent(state, { type: "playCard", seat: "p1", cardId: ids[1]! }, DEFS, RULES),
    ).not.toThrow();

    const resolved = cast(state, ids[0]!);
    expect(resolved.delayed).toHaveLength(1);
    // Now it costs [1]: p1 has no Energy, so it cannot be played.
    expect(() =>
      applyIntent(resolved, { type: "playCard", seat: "p1", cardId: ids[1]! }, DEFS, RULES),
    ).toThrow(IllegalIntentError);

    expect(endTurn(resolved).delayed).toEqual([]);
  });

  it('"This turn, friendly units have +1 Might" is in activeEffects while the window is open', () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [mine, theirs] = [ids[0]!, ids[1]!];
    const { state: next } = runOn(
      state,
      [
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              id: "mightier",
              kind: "passive",
              effects: [
                {
                  affects: { type: "unit", controller: "friendly", location: "base" },
                  op: { kind: "modifyMight", amount: 1 },
                  duration: "thisTurn",
                },
              ],
            },
          },
        },
      ],
      { source: mine },
    );
    const delayedOn = (s: GameState) =>
      activeEffects(s, DEFS).filter((effect) => effect.id.startsWith("delayed:"));
    expect(delayedOn(next).map((effect) => effect.target)).toContain(mine);
    expect(delayedOn(next).map((effect) => effect.target)).not.toContain(theirs);
    expect(getMight(next, DEFS, mine, RULES.effectProviders)).toBe(4);
    expect(getMight(next, DEFS, theirs, RULES.effectProviders)).toBe(3);

    const later = endTurn(next);
    expect(delayedOn(later)).toEqual([]);
    expect(getMight(later, DEFS, mine, RULES.effectProviders)).toBe(3);
  });
});

/* ---------------------------------------------------------------- */
/*  Linked Abilities (394–398)                                      */
/* ---------------------------------------------------------------- */

describe("Linked Abilities (394–398)", () => {
  /** "Banish an enemy unit (with this)." */
  const BANISH_WITH_THIS: Step[] = [
    { kind: "banish", target: { bound: "t" }, bind: "banished" },
    { kind: "linkObjects", linkId: "drive", target: { bound: "banished" } },
  ];
  /** "Return the units banished with this to their owner's hand." */
  const RETURN_LINKED: Step[] = [
    { kind: "readLinked", linkId: "drive", bind: "units" },
    { kind: "returnToHand", target: { bound: "units" } },
  ];

  it("only the unit banished by this, even with another of the same name in the Banishment (398)", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" }, // the Drive (any permanent)
      { defId: "unit", seat: "p2", zone: "base" }, // banished by the Drive
      { defId: "unit", seat: "p2", zone: "banishment" }, // same name, banished by something else
      { defId: "unit", seat: "p2", zone: "base" }, // banished by another source
    ]);
    const [drive, linkedUnit, sameName, otherBanished] = ids as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    const banished = runOn(state, BANISH_WITH_THIS, {
      source: drive,
      targets: { t: [linkedUnit] },
    }).state;
    // Another source banishes a unit and links it under the same name: not the Drive's set.
    const alsoBanished = runOn(banished, BANISH_WITH_THIS, {
      source: sameName,
      targets: { t: [otherBanished] },
    }).state;
    expect(alsoBanished.players.p2.banishment).toHaveLength(3);

    const { state: returned, events } = runOn(alsoBanished, RETURN_LINKED, { source: drive });
    const moved = events.filter((e) => e.kind === "returnedToHand");
    expect(moved).toHaveLength(1);
    expect(returned.players.p2.banishment).toHaveLength(2);
    expect(returned.players.p2.banishment).toContain(sameName);
    expect(returned.players.p2.hand).toHaveLength(state.players.p2.hand.length + 1);

    // The returned card is a new object (124): the set no longer finds it.
    const again = runOn(returned, RETURN_LINKED, { source: drive });
    expect(again.events.filter((e) => e.kind === "returnedToHand")).toEqual([]);
  });

  it("a Delayed Trigger of the same card reads the set (396)", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [drive, target] = [ids[0]!, ids[1]!];
    const { state: next } = runOn(
      state,
      [
        ...BANISH_WITH_THIS,
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "untilYourNextTurn", once: true },
            ability: {
              id: "returnIt",
              kind: "triggered",
              trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
              effect: { kind: "sequence", steps: RETURN_LINKED },
            },
          },
        },
      ],
      { source: drive, targets: { t: [target] } },
    );
    expect(next.players.p2.banishment).toHaveLength(1);
    const back = endTurn(endTurn(next));
    expect(back.players.p2.banishment).toEqual([]);
    expect(back.delayed).toEqual([]);
  });
});
