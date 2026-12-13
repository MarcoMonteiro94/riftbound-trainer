import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  derivedAbilities,
  engineRules,
  killUnits,
  markCleanup,
  settleChain,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ContinuousEffect,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type KeywordInstance,
  type Seat,
} from "@/lib/sim/engine";
import { cardScriptSchema, keywordInstanceSchema } from "@/lib/sim/scripts";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

/** "[Deathknell] — Draw 1." */
const DEATHKNELL_DRAW: KeywordInstance = {
  id: "deathknell",
  ability: {
    id: "draw",
    kind: "triggered",
    trigger: { event: "unitKilled", filter: { self: true } },
    effect: { kind: "draw", amount: 1 },
  },
};

const unitDef = (
  id: string,
  keywords: readonly KeywordInstance[],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords,
  ...extra,
});

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  deathknell: unitDef("deathknell", [DEATHKNELL_DRAW]),
  twoDeathknells: unitDef("twoDeathknells", [DEATHKNELL_DRAW, DEATHKNELL_DRAW]),
  vision: unitDef("vision", [{ id: "vision" }]),
  twoVisions: unitDef("twoVisions", [{ id: "vision" }, { id: "vision" }]),
  temporaryToken: unitDef("temporaryToken", [{ id: "temporary" }], { name: "Sprite Token" }),
  plain: unitDef("plain", []),
};

const RULES: EngineRules = engineRules();

type Zone = "hand" | "base" | "mainDeck";

/** A game where nobody wins on points, with decks to draw from and these cards added. */
function setup(
  cards: readonly { defId: string; seat: Seat; zone: Zone }[],
  tweak: (draft: Draft<GameState>, ids: CardInstanceId[]) => void = () => {},
): { state: GameState; ids: CardInstanceId[] } {
  const ids: CardInstanceId[] = [];
  const add = (draft: Draft<GameState>, defId: string, seat: Seat, zone: Zone) => {
    const id = cardInstanceId(`c${draft.nextInstance}`);
    draft.nextInstance += 1;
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
    return id;
  };
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const seat of ["p1", "p2"] as const) {
      for (let i = 0; i < 4; i += 1) add(draft, "unit", seat, "mainDeck");
    }
    for (const c of cards) ids.push(add(draft, c.defId, c.seat, c.zone));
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
const decide = (state: GameState, answer: unknown) =>
  run(state, {
    type: "decide",
    seat: state.pendingDecision!.seat,
    decisionId: state.pendingDecision!.id,
    answer,
  } as IntentInput);
const endTurn = (state: GameState) => run(state, { type: "endTurn", seat: state.turn.turnPlayer });

/** Kill `unit` by instruction and settle the chain, as a resolving effect would. */
function killByInstruction(state: GameState, unit: CardInstanceId) {
  let events: GameEvent[] = [];
  const after = produce(state, (draft) => {
    const killed: GameEvent[] = [];
    killUnits(
      draft,
      [unit],
      { cause: "instruction", attributedTo: null, rules: RULES, defs: DEFS },
      killed,
    );
    markCleanup(draft, "boardChange");
    events = [...killed, ...settleChain(draft, { defs: DEFS, rules: RULES })];
  });
  return { state: after, events };
}

/** Mark lethal damage on `unit` and run the Cleanup (429.2). */
function killByLethalDamage(state: GameState, unit: CardInstanceId) {
  let events: GameEvent[] = [];
  const after = produce(state, (draft) => {
    draft.cards[unit]!.damage = 99;
    markCleanup(draft, "statusChange");
    events = settleChain(draft, { defs: DEFS, rules: RULES });
  });
  return { state: after, events };
}

const grantTemporary = (unit: CardInstanceId, timestamp: number): ContinuousEffect => ({
  id: `effect:${timestamp}`,
  timestamp,
  sourceId: unit,
  target: unit,
  layer: 3,
  op: { kind: "grantKeyword", keyword: { id: "temporary" } },
  duration: "permanent",
});

/* ---------------------------------------------------------------- */
/*  derivedAbilities                                                */
/* ---------------------------------------------------------------- */

describe("derivedAbilities", () => {
  it("turns each triggered keyword into a synthetic triggered ability", () => {
    const abilities = derivedAbilities([
      DEATHKNELL_DRAW,
      { id: "vision" },
      { id: "vision" },
      { id: "temporary" },
      { id: "tank" },
    ]);
    expect(abilities.map((ability) => ability.id)).toEqual([
      "kw:deathknell:0",
      "kw:vision:0",
      "kw:vision:1",
      "kw:temporary:0",
    ]);
    expect(abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    });
    // 817.1.b: "When this is played, [Predict]".
    expect(abilities[1]).toMatchObject({
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "predict", amount: 1 },
    });
    // 816.1.b: at the start of the controller's Beginning Phase.
    expect(abilities[3]).toMatchObject({
      trigger: { event: "stepStarted", phase: "beginning", step: "beginning", player: "you" },
    });
  });
});

/* ---------------------------------------------------------------- */
/*  808 Deathknell                                                  */
/* ---------------------------------------------------------------- */

describe("Deathknell (808)", () => {
  it.each([
    ["by instruction", killByInstruction],
    ["by lethal damage", killByLethalDamage],
  ] as const)(
    '"[Deathknell] — Draw 1" killed %s: the trigger goes on the chain and draws once it resolves, with the unit in the trash',
    (_how, kill) => {
      const { state, ids } = setup([{ defId: "deathknell", seat: "p1", zone: "base" }]);
      const [unit] = ids as [CardInstanceId];
      const hand = state.players.p1.hand.length;

      const { state: killed, events } = kill(state, unit);
      const death = events.find((e) => e.kind === "unitKilled");
      expect(death).toMatchObject({ unit });
      expect(killed.cards[unit]).toBeUndefined();
      const trashId = death!.kind === "unitKilled" ? death!.trashId : undefined;
      expect(killed.players.p1.trash).toContain(trashId);
      // 808.1.c: "When I die": on the chain, controlled by the unit's controller.
      expect(killed.chain.items).toHaveLength(1);
      expect(killed.chain.items[0]).toMatchObject({
        kind: "ability",
        origin: "triggered",
        controller: "p1",
        status: "finalized",
        abilityId: "kw:deathknell:0",
      });
      expect(killed.players.p1.hand).toHaveLength(hand);

      const resolved = passBoth(killed);
      expect(resolved.chain.items).toEqual([]);
      expect(resolved.players.p1.hand).toHaveLength(hand + 1);
      expect(resolved.players.p1.trash).toContain(trashId);
    },
  );

  it("two instances trigger twice (808.2)", () => {
    const { state, ids } = setup([{ defId: "twoDeathknells", seat: "p1", zone: "base" }]);
    const [unit] = ids as [CardInstanceId];
    const hand = state.players.p1.hand.length;

    const { state: killed } = killByLethalDamage(state, unit);
    expect(killed.pendingTriggers.map((t) => t.abilityId)).toEqual([
      "kw:deathknell:0",
      "kw:deathknell:1",
    ]);
    // 383.3.d: two triggers of one player are ordered.
    expect(killed.pendingDecision).toMatchObject({ seat: "p1", kind: "orderItems" });

    const ordered = decide(killed, [...killed.pendingTriggers.map((t) => t.id)]).state;
    expect(ordered.chain.items).toHaveLength(2);
    const resolved = passBoth(passBoth(ordered));
    expect(resolved.chain.items).toEqual([]);
    expect(resolved.players.p1.hand).toHaveLength(hand + 2);
  });

  it("a granted Deathknell is read while the unit is still on the board (429.1.a.1.b)", () => {
    const { state, ids } = setup([{ defId: "plain", seat: "p1", zone: "base" }], (draft, added) => {
      draft.effects.push({
        id: "effect:1",
        timestamp: 1,
        sourceId: added[0]!,
        target: added[0]!,
        layer: 3,
        op: { kind: "grantKeyword", keyword: DEATHKNELL_DRAW },
        duration: "permanent",
      } as Draft<ContinuousEffect>);
    });
    const [unit] = ids as [CardInstanceId];
    const hand = state.players.p1.hand.length;
    const { state: killed } = killByLethalDamage(state, unit);
    expect(killed.chain.items.map((item) => item.abilityId)).toEqual(["kw:deathknell:0"]);
    expect(passBoth(killed).players.p1.hand).toHaveLength(hand + 1);
  });

  it("triggers with no other triggered ability among the definitions", () => {
    const defs: CardDefinitionMap = { ...BASE_DEFS, deathknell: DEFS.deathknell! };
    const { state, ids } = setup([{ defId: "deathknell", seat: "p2", zone: "base" }]);
    const after = produce(state, (draft) => {
      draft.cards[ids[0]!]!.damage = 99;
      markCleanup(draft, "statusChange");
      settleChain(draft, { defs, rules: RULES });
    });
    expect(after.chain.items).toMatchObject([
      { controller: "p2", abilityId: "kw:deathknell:0", status: "finalized" },
    ]);
  });

  it("a unit without Deathknell puts nothing on the chain when it dies", () => {
    const { state, ids } = setup([{ defId: "plain", seat: "p1", zone: "base" }]);
    const { state: killed } = killByLethalDamage(state, ids[0]!);
    expect(killed.chain.items).toEqual([]);
    expect(killed.pendingTriggers).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  817 Vision                                                      */
/* ---------------------------------------------------------------- */

describe("Vision (817)", () => {
  it("a unit with Vision played triggers Predict 1 for its controller", () => {
    const { state, ids } = setup([{ defId: "vision", seat: "p1", zone: "hand" }]);
    const [card] = ids as [CardInstanceId];
    const top = state.players.p1.mainDeck[0]!;

    const played = apply(state, { type: "playCard", seat: "p1", cardId: card });
    const unit = played.players.p1.base.find((id) => played.cards[id]!.defId === "vision")!;
    expect(unit).toBeDefined();
    expect(played.chain.items).toHaveLength(1);
    expect(played.chain.items[0]).toMatchObject({
      origin: "triggered",
      controller: "p1",
      abilityId: "kw:vision:0",
      sourceId: unit,
    });

    // 437: Predict 1 looks at the top card and asks whether to recycle it.
    const resolving = passBoth(played);
    expect(resolving.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseObjects",
      options: [top],
    });
    let { state: after, events } = decide(resolving, []);
    while (after.pendingDecision !== null) {
      const next = decide(after, after.pendingDecision.options ?? []);
      after = next.state;
      events = [...events, ...next.events];
    }
    expect(events).toContainEqual({ kind: "predicted", seat: "p1", count: 1, recycled: 0 });
    expect(after.players.p1.mainDeck[0]).toBe(top);
    expect(after.chain.items).toEqual([]);
  });

  it("two instances trigger separately (817.2)", () => {
    const { state, ids } = setup([{ defId: "twoVisions", seat: "p1", zone: "hand" }]);
    const played = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    expect(played.pendingTriggers.map((t) => t.abilityId)).toEqual(["kw:vision:0", "kw:vision:1"]);
    expect(played.pendingDecision).toMatchObject({ seat: "p1", kind: "orderItems" });
  });

  it("a unit with Vision already on the board does not trigger when another card is played", () => {
    const { state, ids } = setup([
      { defId: "vision", seat: "p1", zone: "base" },
      { defId: "plain", seat: "p1", zone: "hand" },
    ]);
    const played = apply(state, { type: "playCard", seat: "p1", cardId: ids[1]! });
    expect(played.chain.items).toEqual([]);
    expect(played.pendingTriggers).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  816 Temporary                                                   */
/* ---------------------------------------------------------------- */

describe("Temporary (816)", () => {
  it("a token dies at the start of its controller's next Beginning Phase, before the Scoring Step, and not on the opponent's turn", () => {
    const { state, ids } = setup([{ defId: "temporaryToken", seat: "p1", zone: "base" }]);
    const [token] = ids as [CardInstanceId];

    // p1 ends turn 1; p2's whole turn 2 runs and the token stays.
    const { state: p2Main, events: p2Walk } = endTurn(state);
    expect(p2Main.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
    expect(p2Walk.some((e) => e.kind === "unitKilled")).toBe(false);
    expect(p2Main.players.p1.base).toContain(token);
    expect(p2Main.chain.items).toEqual([]);

    // p2 ends turn 2: p1's Beginning Step puts Temporary on the chain.
    const { state: beginning, events: walk } = endTurn(p2Main);
    expect(beginning.turn).toMatchObject({
      number: 3,
      turnPlayer: "p1",
      phase: "beginning",
      step: "beginning",
    });
    expect(beginning.chain.items).toHaveLength(1);
    expect(beginning.chain.items[0]).toMatchObject({
      abilityId: "kw:temporary:0",
      controller: "p1",
      sourceId: token,
    });
    const steps = walk.flatMap((e) => (e.kind === "stepStarted" ? [e.step] : []));
    expect(steps.at(-1)).toBe("beginning");
    expect(beginning.players.p1.base).toContain(token);

    // It resolves in the Beginning Step: the token dies before the Scoring Step starts.
    const { state: main, events } = run(pass(beginning, "p1"), {
      type: "passPriority",
      seat: "p2",
    });
    const killedAt = events.findIndex((e) => e.kind === "unitKilled" && e.unit === token);
    const scoringAt = events.findIndex((e) => e.kind === "stepStarted" && e.step === "scoring");
    expect(killedAt).toBeGreaterThanOrEqual(0);
    expect(scoringAt).toBeGreaterThan(killedAt);
    expect(events[killedAt]).toMatchObject({ cause: "instruction", attributedTo: token });
    expect(main.players.p1.base).not.toContain(token);
    expect(main.players.p1.trash).toHaveLength(1);
    expect(main.turn).toMatchObject({ number: 3, turnPlayer: "p1", phase: "main" });
  });

  it("granted twice, it triggers only once (816.2)", () => {
    const { state, ids } = setup([{ defId: "plain", seat: "p2", zone: "base" }], (draft, added) => {
      draft.effects.push(
        grantTemporary(added[0]!, 1) as Draft<ContinuousEffect>,
        grantTemporary(added[0]!, 2) as Draft<ContinuousEffect>,
      );
    });
    const [unit] = ids as [CardInstanceId];
    const { state: beginning } = endTurn(state);
    expect(beginning.turn).toMatchObject({ turnPlayer: "p2", phase: "beginning" });
    expect(beginning.pendingTriggers).toEqual([]);
    expect(beginning.chain.items.map((item) => item.abilityId)).toEqual(["kw:temporary:0"]);
    const main = passBoth(beginning);
    expect(main.players.p2.base).not.toContain(unit);
    expect(main.turn).toMatchObject({ turnPlayer: "p2", phase: "main" });
  });
});

/* ---------------------------------------------------------------- */
/*  Script schema                                                   */
/* ---------------------------------------------------------------- */

describe("script schema", () => {
  it("accepts Deathknell with its triggered ability, and rejects it without one", () => {
    expect(keywordInstanceSchema.safeParse(DEATHKNELL_DRAW).success).toBe(true);
    expect(keywordInstanceSchema.safeParse({ id: "deathknell" }).success).toBe(false);
    expect(
      keywordInstanceSchema.safeParse({
        id: "deathknell",
        ability: { id: "p", kind: "passive", effects: [] },
      }).success,
    ).toBe(false);
    const script = (keywords: readonly KeywordInstance[]) =>
      cardScriptSchema.safeParse({ name: "Sprite Token", abilities: [], keywords }).success;
    expect(script([{ id: "temporary" }])).toBe(true);
    expect(script([{ id: "vision" }, { id: "vision" }])).toBe(true);
  });
});
