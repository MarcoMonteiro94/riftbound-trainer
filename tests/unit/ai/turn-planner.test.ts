import { describe, expect, it } from "vitest";
import { produce } from "immer";
import { createBot, createTurnPlanner, DEFAULT_TURN_PLANNER_WEIGHTS } from "@/lib/sim/ai";
import { botInput, botRng } from "@/lib/sim/ai/bot";
import { heuristicBot } from "@/lib/sim/ai/heuristic";
import { buildState } from "@tests/unit/engine/fixtures/build-state";
import { DECK_DEFS } from "@tests/unit/engine/fixtures/decks";
import {
  applyIntent,
  SEATS,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

function poolOf(state: GameState, defs: CardDefinitionMap, seat: Seat = "p1") {
  const main: Record<Seat, string[]> = { p1: [], p2: [] };
  const runes: Record<Seat, string[]> = { p1: [], p2: [] };
  for (const card of Object.values(state.cards)) {
    if (card.token) continue;
    const def = defs[card.defId];
    if (!def || def.type === "legend" || def.type === "battlefield") continue;
    if (def.type === "rune") runes[card.owner].push(card.defId);
    else main[card.owner].push(card.defId);
  }
  void seat;
  return {
    p1: { mainDeck: main.p1, runeDeck: runes.p1 },
    p2: { mainDeck: main.p2, runeDeck: runes.p2 },
  };
}

function plannerFor(
  state: GameState,
  defs: CardDefinitionMap,
  overrides: Partial<Parameters<typeof createTurnPlanner>[0]> = {},
) {
  return createTurnPlanner({
    pool: poolOf(state, defs),
    defs,
    budget: 240,
    ...overrides,
  });
}

function inputAt(state: GameState, seat: Seat, defs: CardDefinitionMap, seed = 1) {
  return botInput(state, seat, defs, { rng: botRng(seed, seat, state.seq) });
}

function finishTurn(
  planner: ReturnType<typeof createTurnPlanner>,
  initial: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
): { state: GameState; actions: IntentInput[] } {
  let state = initial;
  const actions: IntentInput[] = [];
  for (let step = 0; step < 120 && state.status.kind !== "finished"; step++) {
    const legal = {
      p1: inputAt(state, "p1", defs).legal,
      p2: inputAt(state, "p2", defs).legal,
    };
    const acting = SEATS.filter((s) => legal[s].some((intent) => intent.type !== "concede"));
    const actor =
      acting.length === 2 && (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
        ? "p1"
        : acting[0];
    if (!actor) break;
    const input = inputAt(state, actor, defs);
    const intent = actor === seat ? planner.choose(input) : heuristicBot.choose(input);
    expect(legal[actor]).toContainEqual(intent);
    actions.push(intent);
    state = applyIntent(state, intent, defs).state;
    if (actor === seat && intent.type === "endTurn") break;
  }
  return { state, actions };
}

const BOUNCE_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  bounce: {
    ...DECK_DEFS["a-spell"]!,
    id: "bounce",
    name: "bounce",
    energyCost: 0,
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "returnToHand", target: { bound: "target" } },
      ],
    },
  },
};

describe("turn planner: determinism and hidden information", () => {
  it("makes the same choice for the same seed and input", () => {
    const state = buildState({
      p1: {
        hand: ["a-unit-1", "a-unit-2"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
      },
      p2: { base: ["b-unit-1"], mainDeck: ["b-unit-3", "b-unit-4"] },
    });
    const defs = DECK_DEFS;
    const choose = () => {
      const planner = plannerFor(state, defs);
      return planner.choose(inputAt(state, "p1", defs, 9));
    };
    expect(choose()).toEqual(choose());
  });

  it("does not change its choice when the opponent's hidden hand and deck change", () => {
    const base = buildState({
      p1: {
        base: ["a-unit-1"],
        hand: ["a-unit-2"],
        runes: ["a-rune-calm", "a-rune-fury"],
      },
      p2: { hand: ["b-unit-1"], mainDeck: ["b-unit-3", "b-unit-4", "b-unit-5"] },
    });
    const changed = buildState({
      p1: {
        base: ["a-unit-1"],
        hand: ["a-unit-2"],
        runes: ["a-rune-calm", "a-rune-fury"],
      },
      p2: { hand: ["b-unit-5"], mainDeck: ["b-spell", "b-unit-1", "b-unit-2"] },
    });
    const defs = DECK_DEFS;
    expect(botInput(base, "p1", defs, { rng: botRng(3, "p1", base.seq) }).view).toEqual(
      botInput(changed, "p1", defs, { rng: botRng(3, "p1", changed.seq) }).view,
    );
    const pool = {
      p1: poolOf(base, defs).p1,
      p2: {
        mainDeck: [...poolOf(base, defs).p2.mainDeck, ...poolOf(changed, defs).p2.mainDeck],
        runeDeck: [],
      },
    };
    const a = createTurnPlanner({ pool, defs, budget: 120 }).choose(inputAt(base, "p1", defs, 4));
    const b = createTurnPlanner({ pool, defs, budget: 120 }).choose(
      inputAt(changed, "p1", defs, 4),
    );
    expect(a).toEqual(b);
  });

  it("keeps the existing bots' choices unchanged for the same seeds", () => {
    const state = buildState({
      p1: {
        hand: ["a-unit-1", "a-unit-2"],
        base: ["a-unit-3"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
        mainDeck: ["a-unit-5", "a-spell"],
      },
      p2: { base: ["b-unit-1"], mainDeck: ["b-unit-5", "b-gear"] },
    });
    const pool = poolOf(state, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(12, "p1", state.seq) });
    // #1473: três níveis baixam a unidade antes; o movimento continua disponível depois.
    const expected = {
      "facil:1": {
        type: "playCard",
        seat: "p1",
        cardId: "c2",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c6", ability: "exhaust" },
          { runeId: "c7", ability: "exhaust" },
        ],
      },
      "facil:3": {
        type: "playCard",
        seat: "p1",
        cardId: "c2",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c6", ability: "exhaust" },
          { runeId: "c7", ability: "exhaust" },
        ],
      },
      "normal:1": {
        type: "playCard",
        seat: "p1",
        cardId: "c2",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c6", ability: "exhaust" },
          { runeId: "c7", ability: "exhaust" },
        ],
      },
      "normal:3": {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c5"],
        destination: { kind: "battlefield", id: "c14" },
      },
      "dificil:1": {
        type: "playCard",
        seat: "p1",
        cardId: "c2",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c6", ability: "exhaust" },
          { runeId: "c7", ability: "exhaust" },
        ],
      },
      "dificil:3": {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c5"],
        destination: { kind: "battlefield", id: "c14" },
      },
      "mestre:1": {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c5"],
        destination: { kind: "battlefield", id: "c13" },
      },
      "mestre:3": {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c5"],
        destination: { kind: "battlefield", id: "c14" },
      },
    } as const;
    for (const level of ["facil", "normal", "dificil", "mestre"] as const) {
      for (const seed of [1, 3]) {
        const bot = createBot(level, seed, { pool, defs: DECK_DEFS });
        expect(bot.choose(input), `${level}:${seed}`).toEqual(
          expected[`${level}:${seed}` as keyof typeof expected],
        );
      }
    }
  }, 30_000);

  it("validates the budget and search parameters", () => {
    const state = buildState({ p1: { base: ["a-unit-1"] } });
    const defs = DECK_DEFS;
    const base = { pool: poolOf(state, defs), defs };
    expect(() => createTurnPlanner({ ...base, budget: 0 })).toThrow(/budget/);
    expect(() => createTurnPlanner({ ...base, budget: 1.5 })).toThrow(/budget/);
    expect(() => createTurnPlanner({ ...base, budget: 10, candidates: 0 })).toThrow(/candidates/);
    expect(() => createTurnPlanner({ ...base, budget: 10, beamWidth: 0 })).toThrow(/beamWidth/);
    expect(() => createTurnPlanner({ ...base, budget: 10, responsePlans: -1 })).toThrow(
      /responsePlans/,
    );
    expect(() =>
      createTurnPlanner({ ...base, budget: 10, weights: { point: Number.NaN } }),
    ).toThrow(/point/);
    const zeroResponses = createTurnPlanner({ ...base, budget: 40, responsePlans: 0 });
    const state0 = buildState({
      p1: { base: ["a-unit-1"], runes: ["a-rune-fury"] },
      p2: { base: ["b-unit-1"] },
    });
    const input0 = botInput(state0, "p1", defs, { rng: botRng(1, "p1", state0.seq) });
    expect(input0.legal).toContainEqual(zeroResponses.choose(input0));
    expect(() => createTurnPlanner({ ...base, budget: 10, switchMargin: -1 })).toThrow(
      /switchMargin/,
    );
  });

  it("exposes pause points and never exceeds the simulated-play budget", () => {
    const state = buildState({
      p1: {
        hand: ["a-unit-1", "a-unit-2"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
      },
      p2: { base: ["b-unit-1"], mainDeck: ["b-unit-3", "b-unit-4"] },
    });
    const defs = DECK_DEFS;
    const input = inputAt(state, "p1", defs, 5);
    const planner = plannerFor(state, defs, { budget: 40 });
    const gen = planner.search(input);
    let pauses = 0;
    let next = gen.next();
    while (!next.done) {
      expect(next.value.simulatedPlays).toBeGreaterThan(0);
      expect(next.value.simulatedPlays).toBeLessThanOrEqual(40);
      pauses += 1;
      next = gen.next();
    }
    expect(pauses).toBeGreaterThan(0);
    expect(Math.min(pauses, 40)).toBe(pauses);
    expect(input.legal).toContainEqual(next.value.intent);
    expect(planner.lastDecision()?.simulatedPlays).toBeLessThanOrEqual(40);

    const tiny = plannerFor(state, defs, { budget: 1 });
    const choice = tiny.choose(input);
    expect(input.legal).toContainEqual(choice);
    expect(tiny.lastDecision()?.simulatedPlays).toBeLessThanOrEqual(1);
  });

  it("pauses inside legal-intent generation without changing the decision (#1318)", () => {
    const state = buildState({
      p1: {
        base: ["a-unit-1"],
        hand: ["a-unit-1", "a-unit-2"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
      },
      p2: { base: ["b-unit-1"], mainDeck: ["b-unit-3", "b-unit-4"] },
    });
    const defs = DECK_DEFS;
    const input = inputAt(state, "p1", defs, 5);
    const run = (pauseInLegal: boolean) => {
      const planner = plannerFor(state, defs, { budget: 120, pauseInLegal });
      const gen = planner.search(input);
      let pauses = 0;
      let next = gen.next();
      while (!next.done) {
        pauses += 1;
        next = gen.next();
      }
      return { pauses, decision: next.value };
    };
    const coarse = run(false);
    const fine = run(true);
    expect(fine.decision).toEqual(coarse.decision);
    expect(fine.pauses).toBeGreaterThan(coarse.pauses);
  });
});

describe("turn planner: tactics", () => {
  it("finds the victory point through a 2-play sequence", () => {
    const initial = produce(
      buildState({
        p1: { base: ["a-unit-1"] },
        p2: { mainDeck: ["b-unit-1", "b-unit-3"] },
      }),
      (draft) => {
        draft.players.p1.points = 7;
        draft.scoredThisTurn.p1 = [draft.battlefields[0]!.card];
      },
    );
    const defs = DECK_DEFS;
    const planner = plannerFor(initial, defs, { budget: 240 });
    const outcome = finishTurn(planner, initial, "p1", defs);
    expect(outcome.state.status).toMatchObject({ kind: "finished", winner: "p1" });
    expect(outcome.actions.slice(0, 2).map((intent) => intent.type)).toEqual([
      "standardMove",
      "passFocus",
    ]);
  }, 30_000);

  it("does not end the turn with a free conquer available", () => {
    const state = buildState({
      p1: { base: ["a-unit-1"] },
      p2: { mainDeck: ["b-unit-3"] },
    });
    const defs = DECK_DEFS;
    const planner = plannerFor(state, defs, { budget: 240 });
    const choice = planner.choose(inputAt(state, "p1", defs, 2));
    expect(choice).toMatchObject({
      type: "standardMove",
      destination: { kind: "battlefield" },
    });
  }, 30_000);

  it("targets the enemy unit instead of returning its own unit to hand", () => {
    const initial = produce(
      buildState({
        p1: {
          hand: ["bounce"],
          runes: ["a-rune-fury"],
          base: ["a-unit-1"],
        },
        p2: { base: ["b-unit-5"], mainDeck: ["b-unit-3"] },
      }),
      (draft) => {
        draft.battlefields[0]!.units = [draft.players.p1.base[0]!];
        draft.players.p1.base = draft.players.p1.base.slice(1);
        draft.battlefields[1]!.units = [draft.players.p2.base[0]!];
        draft.players.p2.base = draft.players.p2.base.slice(1);
      },
    );
    const defs = BOUNCE_DEFS;
    const planner = plannerFor(initial, defs, { budget: 300 });
    const input = inputAt(initial, "p1", defs, 7);
    const choice = planner.choose(input);
    expect(choice.type).toBe("playCard");
    const plan = planner.lastDecision()?.plannedActions ?? [];
    const decide = plan.find((intent) => intent.type === "decide");
    expect(decide).toBeDefined();
    expect((decide as { answer: unknown }).answer).toEqual([initial.battlefields[1]!.units[0]]);
  }, 30_000);

  it("does not play a bounce spell when the only target is its own unit", () => {
    const initial = produce(
      buildState({
        p1: { hand: ["bounce"], runes: ["a-rune-fury"] },
        p2: { mainDeck: ["b-unit-3"] },
      }),
      (draft) => {
        draft.battlefields[0]!.units = [draft.players.p1.base[0]!];
        draft.players.p1.base = draft.players.p1.base.slice(1);
      },
    );
    const defs = BOUNCE_DEFS;
    const planner = plannerFor(initial, defs, { budget: 240 });
    const choice = planner.choose(inputAt(initial, "p1", defs, 8));
    expect(choice.type).toBe("endTurn");
  }, 30_000);

  it("does not enter a losing trade that hands over the board", () => {
    const state = produce(
      buildState({
        p1: { base: ["a-unit-1"] },
        p2: { base: ["b-unit-5", "b-unit-4"], mainDeck: ["b-unit-3"] },
      }),
      (draft) => {
        draft.battlefields[0]!.controller = "p2";
        draft.battlefields[0]!.units = [draft.players.p2.base[0]!];
        draft.battlefields[1]!.controller = "p2";
        draft.battlefields[1]!.units = [draft.players.p2.base[1]!];
        draft.players.p2.base = [];
      },
    );
    const defs = DECK_DEFS;
    const planner = plannerFor(state, defs, { budget: 240 });
    const choice = planner.choose(inputAt(state, "p1", defs, 3));
    expect(choice.type).toBe("endTurn");
  }, 30_000);
});

describe("turn planner: pressure (#1354)", () => {
  // p2 segura os dois campos com unidades maiores: atacar é perder a unidade.
  const guarded = () =>
    produce(
      buildState({
        p1: { base: ["a-unit-1"] },
        p2: { base: ["b-unit-5", "b-unit-4"], mainDeck: ["b-unit-3"] },
      }),
      (draft) => {
        draft.battlefields[0]!.controller = "p2";
        draft.battlefields[0]!.units = [draft.players.p2.base[0]!];
        draft.battlefields[1]!.controller = "p2";
        draft.battlefields[1]!.units = [draft.players.p2.base[1]!];
        draft.players.p2.base = [];
      },
    );

  const decide = (weights?: { pressure: number }) => {
    const state = guarded();
    const planner = plannerFor(state, DECK_DEFS, weights === undefined ? {} : { weights });
    planner.choose(inputAt(state, "p1", DECK_DEFS, 3));
    return planner.lastDecision()!;
  };

  it("is off by default: weight 0 decides exactly like no weight at all", () => {
    expect(DEFAULT_TURN_PLANNER_WEIGHTS.pressure).toBe(0);
    expect(decide({ pressure: 0 })).toEqual(decide());
    expect(decide().intent.type).toBe("endTurn");
  }, 30_000);

  it("attacks a guarded Battlefield when the weight pays for it", () => {
    expect(decide({ pressure: 20 }).intent).toMatchObject({
      type: "standardMove",
      destination: { kind: "battlefield" },
    });
  }, 30_000);
});

describe("turn planner: plan reuse", () => {
  it("follows the predicted continuation without searching again", () => {
    const initial = produce(
      buildState({
        p1: { base: ["a-unit-1"] },
        p2: { mainDeck: ["b-unit-1", "b-unit-3"] },
      }),
      (draft) => {
        draft.players.p1.points = 7;
        draft.scoredThisTurn.p1 = [draft.battlefields[0]!.card];
      },
    );
    const defs = DECK_DEFS;
    const planner = plannerFor(initial, defs, { budget: 300 });
    const first = planner.choose(inputAt(initial, "p1", defs, 1));
    expect(first.type).toBe("standardMove");
    expect(planner.lastDecision()?.source).toBe("plan");
    const afterFirst = applyIntent(initial, first, defs).state;
    const second = planner.choose(inputAt(afterFirst, "p1", defs, 1));
    expect(second.type).toBe("passFocus");
    expect(planner.lastDecision()).toMatchObject({ source: "reuse", simulatedPlays: 0 });
  }, 30_000);
});

describe("turn planner: time limit for the host (#1500)", () => {
  const state = buildState({
    p1: {
      hand: ["a-unit-1", "a-unit-2"],
      base: ["a-unit-3"],
      runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury", "a-rune-calm"],
      mainDeck: ["a-unit-5"],
    },
    p2: { base: ["b-unit-1"], mainDeck: ["b-unit-3", "b-unit-4"] },
  });
  const decide = (overrides: Partial<Parameters<typeof createTurnPlanner>[0]>) => {
    const planner = plannerFor(state, DECK_DEFS, overrides);
    const input = inputAt(state, "p1", DECK_DEFS, 7);
    const intent = planner.choose(input);
    expect(input.legal).toContainEqual(intent);
    return planner.lastDecision()!;
  };
  /** Um relógio que anda `step` ms a cada leitura. */
  const clock = (step: number) => {
    let time = 0;
    return () => (time += step);
  };

  it("stops simulating when the time is up and still answers a legal intent", () => {
    const free = decide({});
    const capped = decide({ now: clock(1), timeLimitMs: 12 });
    expect(capped.simulatedPlays).toBeGreaterThan(0);
    expect(capped.simulatedPlays).toBeLessThan(free.simulatedPlays);
    expect(capped.budgetExhausted).toBe(true);
  });

  it("answers from the heuristic when there is no time to simulate anything", () => {
    const decision = decide({ now: clock(1000), timeLimitMs: 1 });
    expect(decision.simulatedPlays).toBe(0);
    expect(decision.source).toBe("heuristic");
  });

  it("decides the same as without a clock while there is time left", () => {
    const free = decide({});
    const timed = decide({ now: () => 0, timeLimitMs: 1000 });
    expect(timed.intent).toEqual(free.intent);
    expect(timed.simulatedPlays).toBe(free.simulatedPlays);
  });

  it("rejects a time limit that is not a positive number", () => {
    expect(() => plannerFor(state, DECK_DEFS, { now: () => 0, timeLimitMs: 0 })).toThrow(
      /timeLimitMs/,
    );
  });
});
