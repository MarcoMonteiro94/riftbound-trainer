/**
 * Phase 2 smoke test: a deterministic bot plays full Duels until someone wins
 * by points (323.1, 474, 432.3.c), with Showdowns, Combat, Scoring and Burn
 * Out working together. At every step each legal intent of both seats must be
 * accepted by `applyIntent`, exactly one seat may act, and conservation holds.
 *
 * The bot prefers, in order: answering a decision (the candidates in turn),
 * the setup intents, a Standard Move to a battlefield it does not control
 * (the biggest group first), playing a unit, then passing (passFocus,
 * passPriority or endTurn).
 */

import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  drawCards,
  engineRules,
  hashState,
  legalIntents,
  moveCard,
  replay,
  SEATS,
  type CardDefinitionMap,
  type CombatHook,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const DEFS: CardDefinitionMap = DECK_DEFS;
const SEEDS = [1, 2, 3] as const;
const MAX_TURNS = 60;
const MAX_STEPS = 20_000;

type StandardMove = Extract<IntentInput, { type: "standardMove" }>;

const PASSES = new Set<IntentInput["type"]>(["passFocus", "passPriority", "endTurn"]);

/** The bot's pick for `seat`, or null when it has nothing but `concede`. */
function botPick(state: GameState, intents: readonly IntentInput[]): IntentInput | null {
  const first = (type: IntentInput["type"]) => intents.find((intent) => intent.type === type);
  // A decision: the candidates in turn (by seq), so every kind of answer gets played.
  const decides = intents.filter((intent) => intent.type === "decide");
  if (decides.length > 0) return decides[state.seq % decides.length]!;
  const setup = first("mulligan") ?? first("startGame");
  if (setup) return setup;

  // A Standard Move to a battlefield the bot does not control, the biggest group first.
  let attack: StandardMove | null = null;
  for (const intent of intents) {
    if (intent.type !== "standardMove" || intent.destination.kind !== "battlefield") continue;
    const id = intent.destination.id;
    const controller = state.battlefields.find((bf) => bf.card === id)?.controller;
    if (controller === intent.seat) continue;
    if (attack === null || intent.unitIds.length > attack.unitIds.length) attack = intent;
  }
  if (attack) return attack;

  const unit = intents.find(
    (intent) =>
      intent.type === "playCard" &&
      DEFS[state.cards[intent.cardId as keyof GameState["cards"]]!.defId]!.type === "unit",
  );
  return unit ?? intents.find((intent) => PASSES.has(intent.type)) ?? null;
}

interface Counters {
  nonCombatShowdowns: number;
  combatsWithDeath: number;
  holds: number;
  conquers: number;
}

interface Match {
  readonly state: GameState;
  readonly log: IntentInput[];
  readonly counters: Counters;
}

function play(seed: number): Match {
  const config = duelConfigF2(seed);
  let state = createGame(config, DEFS);
  const log: IntentInput[] = [];
  const counters: Counters = { nonCombatShowdowns: 0, combatsWithDeath: 0, holds: 0, conquers: 0 };
  for (let step = 0; state.status.kind !== "finished"; step++) {
    if (step >= MAX_STEPS) throw new Error(`seed ${seed}: no winner after ${MAX_STEPS} steps`);
    if (state.turn.number > MAX_TURNS)
      throw new Error(`seed ${seed}: no winner in ${MAX_TURNS} turns`);
    assertConservation(state);

    const picks: IntentInput[] = [];
    for (const seat of SEATS) {
      const intents = legalIntents(state, seat, DEFS);
      // Property: every intent offered is accepted on this very state.
      for (const intent of intents) {
        expect(() => applyIntent(state, intent, DEFS), JSON.stringify(intent)).not.toThrow();
      }
      const pick = botPick(state, intents);
      if (pick) picks.push(pick);
    }
    // One seat acts at a moment, except the simultaneous mulligan (#1030).
    const pending = state.turn.mulliganPending;
    expect(picks, `seed ${seed}, step ${step}`).toHaveLength(
      state.turn.phase === "mulligan" ? Number(pending.p1) + Number(pending.p2) : 1,
    );

    const result = applyIntent(state, picks[0]!, DEFS);
    count(result.events, counters);
    log.push(picks[0]!);
    state = result.state;
  }
  assertConservation(state);
  return { state, log, counters };
}

function count(events: readonly GameEvent[], counters: Counters): void {
  for (const event of events) {
    if (event.kind === "showdownEnded") counters.nonCombatShowdowns += 1;
    if (event.kind === "scored" && event.method === "hold") counters.holds += 1;
    if (event.kind === "scored" && event.method === "conquer") counters.conquers += 1;
  }
  const combatDamage = events.some((event) => event.kind === "damageDealt" && event.combat);
  if (combatDamage && events.some((event) => event.kind === "unitKilled")) {
    counters.combatsWithDeath += 1;
  }
}

describe("smoke: bot play until victory (323.1, 474, 487)", () => {
  const matches = SEEDS.map((seed) => ({ seed, ...play(seed) }));

  it.each(matches.map((match) => [match.seed, match] as const))(
    "seed %i ends with a winner by victory in fewer than 60 turns",
    (_seed, match) => {
      expect(match.state.status).toMatchObject({ kind: "finished", reason: "victory" });
      expect(match.state.turn.number).toBeLessThan(MAX_TURNS);
      for (const seat of SEATS) expect(legalIntents(match.state, seat, DEFS)).toEqual([]);
    },
  );

  it("covers a Non-Combat Showdown, a Combat with a death, a Hold and a Conquer", () => {
    const total = matches.reduce<Counters>(
      (sum, { counters }) => ({
        nonCombatShowdowns: sum.nonCombatShowdowns + counters.nonCombatShowdowns,
        combatsWithDeath: sum.combatsWithDeath + counters.combatsWithDeath,
        holds: sum.holds + counters.holds,
        conquers: sum.conquers + counters.conquers,
      }),
      { nonCombatShowdowns: 0, combatsWithDeath: 0, holds: 0, conquers: 0 },
    );
    expect(total.nonCombatShowdowns).toBeGreaterThan(0);
    expect(total.combatsWithDeath).toBeGreaterThan(0);
    expect(total.holds).toBeGreaterThan(0);
    expect(total.conquers).toBeGreaterThan(0);
  });

  it("replay(config, log) reaches the same final hash, stable across runs", () => {
    // The pinned hashes prove stability across runs; playing every seed again
    // (with the per-step property check) doubled the cost and timed out in CI (#154).
    const hashes = matches.map(({ seed, log, state }) => {
      const replayed = replay(duelConfigF2(seed), log, DEFS).state;
      expect(hashState(replayed)).toBe(hashState(state));
      return hashState(state);
    });
    expect(hashes).toEqual(["35ee0fd06158daa6", "c0404fee2df763a6", "ebce8f97cf1a7e73"]);
  });
});

/* ---------------------------------------------------------------- */
/*  Dedicated endings                                               */
/* ---------------------------------------------------------------- */

const ofKind = <K extends GameEvent["kind"]>(events: readonly GameEvent[], kind: K) =>
  events.filter((event): event is Extract<GameEvent, { kind: K }> => event.kind === kind);

/** Empty `seat`'s Main Deck and Trash: its next draw burns out until the other player wins. */
function emptyDeckAndTrash(draft: Draft<GameState>, seat: Seat) {
  const zones = draft.players[seat];
  zones.banishment.push(...zones.mainDeck.splice(0), ...zones.trash.splice(0));
}

describe("ending by repeated Burn Out (432.3)", () => {
  it("an empty deck and trash: the next Draw Phase burns out until the opponent wins at once", () => {
    // p2 is the Turn Player; ending the turn walks p1's turn to its Draw Phase.
    const state = produce(buildState({ turnPlayer: "p2", turn: 2 }), (draft) => {
      emptyDeckAndTrash(draft, "p1");
    });
    assertConservation(state);
    const { state: after, events } = applyIntent(state, { type: "endTurn", seat: "p2" }, DEFS);
    assertConservation(after);
    expect(ofKind(events, "burnOut")).toHaveLength(after.victoryScore);
    expect(after.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    expect(after.turn.phase).toBe("draw");
    for (const seat of SEATS) expect(legalIntents(after, seat, DEFS)).toEqual([]);
  });
});

describe("Combat endings that stop the Resolution Step (196, 432.3.c.1, 468)", () => {
  /** p1 (Might 3) attacks p2's battlefield (Might 2) with an empty deck and trash. */
  function attack(points: number, rules?: EngineRules) {
    const base = buildState({ p1: { base: ["a-unit-3"] }, p2: { base: ["b-unit-1"] } });
    const attacker = base.players.p1.base[0]!;
    const defender = base.players.p2.base[0]!;
    const bf = base.battlefields[0]!.card;
    let state = produce(base, (draft) => {
      moveCard(draft, defender, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.battlefields[0]!.controller = "p2";
      draft.players.p1.points = points;
      emptyDeckAndTrash(draft, "p1");
    });
    const events: GameEvent[] = [];
    const step = (intent: IntentInput) => {
      const result = applyIntent(state, intent, DEFS, rules);
      assertConservation(result.state);
      events.push(...result.events);
      state = result.state;
    };
    step({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker],
      destination: { kind: "battlefield", id: bf },
    });
    step({ type: "passFocus", seat: "p1" });
    step({ type: "passFocus", seat: "p2" });
    return { state, events, bf };
  }

  it("Burn Out during a Conquer: the denied Final Point draws, burns out and p2 wins", () => {
    // 7 points and the other battlefield not Scored: the Conquer draws instead (473.1.b).
    const { state, events, bf } = attack(7);
    expect(ofKind(events, "finalPointDenied")).toEqual([
      { kind: "finalPointDenied", seat: "p1", battlefield: bf },
    ]);
    expect(ofKind(events, "burnOut").length).toBeGreaterThan(0);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    // The Combat never ends (468.7 does not happen) and nothing is left to run.
    expect(ofKind(events, "combatEnded")).toEqual([]);
    expect(state.pendingTasks).toEqual([]);
    for (const seat of SEATS) expect(legalIntents(state, seat, DEFS)).toEqual([]);
  });

  it("an end-of-combat effect that ends the game: nothing after it runs", () => {
    // 468.7.b: the end hook makes p1 draw from an empty deck and trash.
    const end: CombatHook = (draft, _bf, ctx) => {
      drawCards(draft, "p1", 1, ctx.rules, ctx.events);
    };
    const { state, events } = attack(0, engineRules({ combat: { end } }));
    expect(ofKind(events, "scored")).toMatchObject([{ seat: "p1", method: "conquer" }]);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    // 468.7: the Showdown is not closed and combatEnded is not emitted after the win.
    expect(ofKind(events, "combatEnded")).toEqual([]);
    expect(state.showdown).not.toBeNull();
    for (const seat of SEATS) expect(legalIntents(state, seat, DEFS)).toEqual([]);
  });
});
