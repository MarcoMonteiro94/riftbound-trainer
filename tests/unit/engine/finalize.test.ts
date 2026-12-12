import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  IllegalIntentError,
  legalIntents,
  locateCard,
  REDUCERS,
  PLAY_ABILITY,
  runFinalization,
  settleChain,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChooseHook,
  type ContinuousEffect,
  type CostHook,
  type EffectProvider,
  type EngineRules,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type IntentOf,
  type Seat,
  type Step,
  type StepHandler,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  A fake step and fake cards                                      */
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

const spellDef = (id: string, extra: object = {}) => ({
  id,
  name: id,
  type: "spell" as const,
  domains: ["fury" as const],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...extra,
});

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  plainSpell: spellDef("plainSpell"),
  counterSpell: spellDef("counterSpell", { effect: counter(1) }),
  costlySpell: spellDef("costlySpell", { energyCost: 1, effect: counter(1) }),
  reactionCounter: spellDef("reactionCounter", {
    keywords: [{ id: "reaction" }],
    effect: counter(1),
  }),
  maySpell: spellDef("maySpell", {
    keywords: [{ id: "reaction" }],
    effect: { kind: "may", step: counter(3) } as unknown as Step,
  }),
  source: {
    ...BASE_DEFS.unit!,
    id: "source",
    abilities: [
      {
        id: "ping",
        kind: "activated",
        cost: {},
        effect: counter(2),
      },
    ],
  },
};

const RULES = engineRules({ stepHandlers: { testCounter: testCounter as StepHandler } });

type Zone = "hand" | "base";

/** A game where nobody wins on points, with these cards added (fresh ids, in order). */
function setup(cards: readonly { defId: string; seat: Seat; zone: Zone }[]): {
  state: GameState;
  ids: CardInstanceId[];
} {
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
  });
  return { state, ids };
}

const apply = (state: GameState, intent: IntentInput, rules: EngineRules = RULES) =>
  applyIntent(state, intent, DEFS, rules).state;
const play = (state: GameState, seat: Seat, cardId: CardInstanceId, rules = RULES) =>
  apply(state, { type: "playCard", seat, cardId }, rules);
const pass = (state: GameState, seat: Seat, rules = RULES) =>
  apply(state, { type: "passPriority", seat }, rules);

function rejection(state: GameState, intent: IntentInput, rules = RULES): IllegalIntentCode | null {
  try {
    applyIntent(state, intent, DEFS, rules);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

const trashOf = (state: GameState, seat: Seat, defId: string) =>
  state.players[seat].trash.filter((id) => state.cards[id]!.defId === defId);

/* ---------------------------------------------------------------- */
/*  359.3.d: the spell runs its script                              */
/* ---------------------------------------------------------------- */

describe("spell resolution through the DSL (359.3.d)", () => {
  it("runs the script, then the spell goes to its owner's Trash as a new object (124)", () => {
    const { state, ids } = setup([{ defId: "counterSpell", seat: "p1", zone: "hand" }]);
    const played = play(state, "p1", ids[0]!);
    const onChain = played.chain.items[0]!.sourceId!;
    expect(played.players.p1.points).toBe(0);

    const resolved = pass(pass(played, "p1"), "p2");
    expect(resolved.players.p1.points).toBe(1);
    expect(resolved.chain.items).toEqual([]);
    const [trashed] = trashOf(resolved, "p1", "counterSpell");
    expect(trashed).toBeDefined();
    expect(trashed).not.toBe(onChain);
    expect(trashed).not.toBe(ids[0]);
    expect(resolved.cards[onChain]).toBeUndefined();
    expect(resolved.resolving).toBe(false);
    expect(resolved.chain.priority).toBe("p1");
  });

  it("goes to the owner's Trash even when another player controls the spell", () => {
    const { state, ids } = setup([{ defId: "counterSpell", seat: "p1", zone: "hand" }]);
    const played = play(state, "p1", ids[0]!);
    const stolen = produce(played, (draft) => {
      const item = draft.chain.items[0]!;
      item.controller = "p2";
      draft.cards[item.sourceId!]!.controller = "p2";
      draft.chain.priority = "p2";
    });
    const resolved = pass(pass(stolen, "p2"), "p1");
    expect(trashOf(resolved, "p1", "counterSpell")).toHaveLength(1);
    expect(resolved.players.p2.trash).toEqual([]);
  });

  it("a spell with no script still resolves with no effect", () => {
    const { state, ids } = setup([{ defId: "plainSpell", seat: "p1", zone: "hand" }]);
    const resolved = pass(pass(play(state, "p1", ids[0]!), "p1"), "p2");
    expect(trashOf(resolved, "p1", "plainSpell")).toHaveLength(1);
    expect(resolved.players.p1.points).toBe(0);
  });
});

/* ---------------------------------------------------------------- */
/*  412 during a resolution                                         */
/* ---------------------------------------------------------------- */

describe("a spell whose script waits on a decision (412, 321)", () => {
  /** p1's counterSpell below p2's maySpell; p2's resolves and asks "you may". */
  function suspended() {
    const { state, ids } = setup([
      { defId: "counterSpell", seat: "p1", zone: "hand" },
      { defId: "maySpell", seat: "p2", zone: "hand" },
    ]);
    let s = play(state, "p1", ids[0]!);
    s = pass(s, "p1");
    s = play(s, "p2", ids[1]!);
    const chained = s.chain.items.map((item) => item.id);
    s = pass(pass(s, "p2"), "p1");
    return { state: s, chained };
  }

  it("stays on the chain, resolving, until the decide", () => {
    const { state, chained } = suspended();
    expect(state.pendingDecision).toMatchObject({ seat: "p2", kind: "yesNo" });
    expect(state.resolving).toBe(true);
    expect(state.chain.resolvingItem).toBe(chained[1]);
    expect(state.chain.items.map((item) => item.id)).toEqual(chained);
    expect(locateCard(state, state.chain.items[1]!.sourceId!)).toEqual({ zone: "chain" });
    expect(state.chain.priority).toBeNull();
  });

  it("rejects passPriority meanwhile, and nothing else resolves (321)", () => {
    const { state } = suspended();
    for (const seat of ["p1", "p2"] as const) {
      expect(rejection(state, { type: "passPriority", seat })).toBe("decision_pending");
    }
    expect(state.players.p1.points).toBe(0);
    expect(trashOf(state, "p1", "counterSpell")).toEqual([]);
  });

  it("finishes after the answer: the effect ends, the spell leaves, the one below waits", () => {
    const { state, chained } = suspended();
    const decision = state.pendingDecision!;
    // A pending resolution survives a JSON round trip (replays, persistence).
    const saved = JSON.parse(JSON.stringify(state)) as GameState;
    const after = apply(saved, {
      type: "decide",
      seat: "p2",
      decisionId: decision.id,
      answer: true,
    });
    expect(after.players.p1.points).toBe(3);
    expect(after.resolving).toBe(false);
    expect(after.chain.resolvingItem).toBeUndefined();
    expect(after.chain.items.map((item) => item.id)).toEqual([chained[0]]);
    expect(trashOf(after, "p2", "maySpell")).toHaveLength(1);
    expect(after.chain.priority).toBe("p1");
    expect(after.chain.passes).toEqual([]);

    // The spell below only resolves after both pass again.
    const done = pass(pass(after, "p1"), "p2");
    expect(done.players.p1.points).toBe(31);
    expect(done.chain.items).toEqual([]);
  });

  it("declining still ends the resolution", () => {
    const { state } = suspended();
    const after = apply(state, {
      type: "decide",
      seat: "p2",
      decisionId: state.pendingDecision!.id,
      answer: false,
    });
    expect(after.players.p1.points).toBe(0);
    expect(after.chain.items).toHaveLength(1);
    expect(after.resolving).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  Abilities go through the same steps (400–407)                   */
/* ---------------------------------------------------------------- */

describe("an ability item through the pipeline (400–407)", () => {
  const seen: string[] = [];
  const recordChoice: ChooseHook = (_draft, item) => {
    seen.push(`choose:${item.kind}`);
  };
  const recordCost: CostHook = (_state, item, cost) => {
    seen.push(`cost:${item.kind}`);
    return cost;
  };
  const HOOKED = engineRules({
    stepHandlers: { testCounter: testCounter as StepHandler },
    finalization: { chooseHooks: [recordChoice], costHooks: [recordCost] },
  });

  /** p1 plays the `ping` ability of its `source` unit, as an intent would. */
  function playAbility(state: GameState, source: CardInstanceId): GameState {
    return produce(state, (draft) => {
      runFinalization(
        draft,
        {
          item: {
            kind: "ability",
            controller: "p1",
            sourceId: source,
            payload: { type: PLAY_ABILITY, defId: "source" },
            abilityId: "ping",
            frame: { source, controller: "p1", bindings: {}, targets: {}, modes: [] },
          },
          baseCost: { energy: 0, power: [] },
        },
        HOOKED.finalization,
        {
          defs: DEFS,
          reject: (code, message) => {
            throw new IllegalIntentError(code, message, null);
          },
        },
      );
      expect(draft.chain.items.at(-1)!.status).toBe("pending");
      settleChain(draft, { defs: DEFS, rules: HOOKED });
    });
  }

  it("becomes Finalized, takes passes and resolves LIFO with a spell (407.5)", () => {
    seen.length = 0;
    const { state, ids } = setup([
      { defId: "source", seat: "p1", zone: "base" },
      { defId: "reactionCounter", seat: "p1", zone: "hand" },
    ]);
    let s = playAbility(state, ids[0]!);
    expect(seen).toEqual(["choose:ability", "cost:ability"]);
    const ability = s.chain.items[0]!;
    expect(ability).toMatchObject({ kind: "ability", status: "finalized", abilityId: "ping" });
    expect(s.chain.priority).toBe("p1");

    // p1 answers its own ability with a Reaction spell, which goes on top.
    s = play(s, "p1", ids[1]!, HOOKED);
    expect(seen).toEqual(["choose:ability", "cost:ability", "choose:card", "cost:card"]);
    expect(s.chain.items.map((item) => item.kind)).toEqual(["ability", "card"]);

    s = pass(s, "p1", HOOKED);
    expect(s.chain.passes).toEqual(["p1"]);
    s = pass(s, "p2", HOOKED);
    expect(s.players.p1.points).toBe(1); // the spell first
    expect(s.chain.items.map((item) => item.id)).toEqual([ability.id]);

    s = pass(pass(s, "p1", HOOKED), "p2", HOOKED);
    expect(s.players.p1.points).toBe(12); // then the ability
    expect(s.chain.items).toEqual([]);
    expect(locateCard(s, ids[0]!)).toEqual({ zone: "base", seat: "p1" });
  });

  it("an Add ability resolves as soon as it is finalized (401.2)", () => {
    const { state, ids } = setup([{ defId: "source", seat: "p1", zone: "base" }]);
    const s = produce(state, (draft) => {
      runFinalization(
        draft,
        {
          item: {
            kind: "ability",
            controller: "p1",
            sourceId: ids[0]!,
            payload: { type: PLAY_ABILITY, defId: "source" },
            abilityId: "ping",
            origin: "add",
          },
          baseCost: { energy: 0, power: [] },
        },
        HOOKED.finalization,
        { defs: DEFS, reject: () => undefined as never },
      );
      settleChain(draft, { defs: DEFS, rules: HOOKED });
    });
    expect(s.players.p1.points).toBe(2);
    expect(s.chain.items).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  Step 3 hooks and 358.5                                          */
/* ---------------------------------------------------------------- */

describe("a cost hook (356, 358.5)", () => {
  const plusOne: CostHook = (_state, _item, cost) => ({ ...cost, energy: cost.energy + 1 });
  const TAXED = engineRules({
    stepHandlers: { testCounter: testCounter as StepHandler },
    finalization: { costHooks: [plusOne] },
  });

  function withRunes(count: number) {
    return setup([
      { defId: "costlySpell", seat: "p1", zone: "hand" },
      ...Array.from({ length: count }, () => ({
        defId: "rune",
        seat: "p1" as const,
        zone: "base" as const,
      })),
    ]);
  }

  const playWith = (runes: CardInstanceId[], card: CardInstanceId): IntentInput => ({
    type: "playCard",
    seat: "p1",
    cardId: card,
    payWith: runes.map((runeId) => ({ runeId, ability: "exhaust" as const })),
  });

  it("makes the play fail without the extra Energy, and nothing persists", () => {
    const { state, ids } = withRunes(1);
    const [card, rune] = ids as [CardInstanceId, CardInstanceId];
    // Without the hook one Energy is enough.
    expect(rejection(state, playWith([rune], card), RULES)).toBeNull();
    expect(rejection(state, playWith([rune], card), TAXED)).toBe("cannot_pay_cost");

    // Steps 1–4 had already moved the card and exhausted the rune when paying failed…
    const partial = produce(state, (draft) => {
      expect(() =>
        REDUCERS.playCard(draft, playWith([rune], card) as IntentOf<"playCard">, {
          defs: DEFS,
          rules: TAXED,
          reject: (code, message) => {
            throw new IllegalIntentError(code, message, null);
          },
        }),
      ).toThrow(IllegalIntentError);
    });
    expect(partial.cards[rune]!.exhausted).toBe(true);
    expect(partial.chain.items).toHaveLength(1);
    // …and applyIntent undoes all of it: the state is unchanged.
    expect(() => apply(state, playWith([rune], card), TAXED)).toThrow(IllegalIntentError);
    expect(state.cards[rune]!.exhausted).toBe(false);
    expect(locateCard(state, card)).toEqual({ zone: "hand", seat: "p1" });
    expect(state.chain.items).toEqual([]);
  });

  it("is counted by legalIntents, which pays the extra Energy", () => {
    const { state, ids } = withRunes(2);
    const [card, r1, r2] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const plays = (rules: EngineRules) =>
      legalIntents(state, "p1", DEFS, rules).filter(
        (intent) => intent.type === "playCard" && intent.cardId === card,
      );
    expect(plays(RULES)).toHaveLength(1);
    const [taxed] = plays(TAXED);
    expect(taxed).toMatchObject({ payWith: [{ runeId: r1 }, { runeId: r2 }] });
  });

  it("lets the play through with the extra Energy", () => {
    const { state, ids } = withRunes(2);
    const [card, r1, r2] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const after = apply(state, playWith([r1, r2], card), TAXED);
    expect(after.chain.items).toHaveLength(1);
    expect(after.cards[r1]!.exhausted && after.cards[r2]!.exhausted).toBe(true);
    expect(after.runePools.p1.energy).toBe(0);
  });
});

/* ---------------------------------------------------------------- */
/*  Timing from timingOf (159.2, 806, 813)                          */
/* ---------------------------------------------------------------- */

describe("timing by keyword (timingOf)", () => {
  /** p1's spell on the chain, p2 holding Priority: a Closed State. */
  function closed() {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "counterSpell", seat: "p2", zone: "hand" },
    ]);
    const s = pass(play(state, "p1", ids[0]!), "p1");
    return { state: s, reactor: ids[1]! };
  }

  const granting =
    (target: CardInstanceId): EffectProvider =>
    () => [
      {
        id: "test:grantReaction",
        timestamp: 0,
        sourceId: target,
        target,
        layer: 3,
        op: { kind: "grantKeyword", keyword: { id: "reaction" } },
        duration: "permanent",
      } satisfies ContinuousEffect,
    ];

  it("lets a spell with a granted Reaction be played in a Closed State", () => {
    const { state, reactor } = closed();
    const intent: IntentInput = { type: "playCard", seat: "p2", cardId: reactor };
    expect(state.chain.priority).toBe("p2");
    expect(rejection(state, intent)).toBe("invalid_timing");

    const GRANTED = engineRules({
      stepHandlers: { testCounter: testCounter as StepHandler },
      effectProviders: [granting(reactor)],
    });
    const after = apply(state, intent, GRANTED);
    expect(after.chain.items.map((item) => item.controller)).toEqual(["p1", "p2"]);
    expect(legalIntents(state, "p2", DEFS, GRANTED)).toContainEqual(intent);
    expect(legalIntents(state, "p2", DEFS, RULES)).not.toContainEqual(intent);
  });
});
