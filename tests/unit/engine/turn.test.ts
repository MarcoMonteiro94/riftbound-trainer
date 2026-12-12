import { produce } from "immer";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyIntent,
  DEFAULT_RULES,
  assertConservation,
  chainItemId,
  createGame,
  drawCards,
  emptyRunePool,
  IllegalIntentError,
  opponentOf,
  SEATS,
  shuffle,
  TURN_HOOKS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type RunePool,
  type Seat,
} from "@/lib/sim/engine";
import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";

/* ---------------------------------------------------------------- */
/*  Fixtures                                                        */
/* ---------------------------------------------------------------- */

function def(id: string, type: CardDefinition["type"], domains: CardDefinition["domains"] = []) {
  const abilities = type === "rune" ? { abilities: BASIC_RUNE_ABILITIES } : {};
  return {
    id,
    name: id,
    type,
    domains,
    energyCost: 0,
    powerCost: [],
    tags: [],
    ...abilities,
  } as CardDefinition;
}

/** Every card has its own definition so a test can follow it across moves (124). */
function buildDefs(mainSize: number): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = {};
  for (const seat of SEATS) {
    defs[`${seat}-legend`] = def(`${seat}-legend`, "legend");
    defs[`${seat}-champion`] = def(`${seat}-champion`, "unit");
    for (let i = 0; i < mainSize; i++) defs[`${seat}-m${i}`] = def(`${seat}-m${i}`, "unit");
    for (let i = 0; i < 12; i++) defs[`${seat}-r${i}`] = def(`${seat}-r${i}`, "rune", ["fury"]);
    for (let i = 0; i < 3; i++) defs[`${seat}-bf${i}`] = def(`${seat}-bf${i}`, "battlefield");
  }
  return defs;
}

const MAIN_SIZE = 40;
const DEFS = buildDefs(MAIN_SIZE);

function config(seed: number, mainSize: number) {
  const deck = (seat: Seat) => ({
    legend: `${seat}-legend`,
    champion: `${seat}-champion`,
    mainDeck: Array.from({ length: mainSize }, (_, i) => `${seat}-m${i}`),
    runeDeck: Array.from({ length: 12 }, (_, i) => `${seat}-r${i}`),
    battlefields: [0, 1, 2].map((i) => `${seat}-bf${i}`),
  });
  return { seed, mode: "duel" as const, players: { p1: deck("p1"), p2: deck("p2") } };
}

function apply(state: GameState, intent: IntentInput, defs: CardDefinitionMap = DEFS) {
  return applyIntent(state, intent, defs);
}

/** A Duel after both mulligans (keeping the hand), waiting for `startGame`. */
function readyGame(seed = 7, mainSize = MAIN_SIZE, defs = DEFS): GameState {
  let state = createGame(config(seed, mainSize), defs);
  const first = state.turn.firstPlayer;
  state = apply(state, { type: "mulligan", seat: first, cardIds: [] }, defs).state;
  state = apply(state, { type: "mulligan", seat: opponentOf(first), cardIds: [] }, defs).state;
  return state;
}

/** A Duel in the First Player's turn-1 Main Phase. */
function startedGame(seed = 7): { state: GameState; events: GameEvent[] } {
  const state = readyGame(seed);
  const { state: next, events } = apply(state, { type: "startGame", seat: state.turn.firstPlayer });
  return { state: next, events };
}

function endTurn(state: GameState, defs: CardDefinitionMap = DEFS) {
  return apply(state, { type: "endTurn", seat: state.turn.turnPlayer }, defs);
}

const runesIn = (state: GameState, seat: Seat, defs: CardDefinitionMap = DEFS) =>
  state.players[seat].base.filter((id) => defs[state.cards[id]!.defId]!.type === "rune");

const defIds = (state: GameState, ids: readonly CardInstanceId[]) =>
  ids.map((id) => state.cards[id]!.defId);

function rejectionCode(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    apply(state, intent);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

const originalHooks = { ...TURN_HOOKS };
afterEach(() => {
  Object.assign(TURN_HOOKS, originalHooks);
});

/* ---------------------------------------------------------------- */
/*  startGame and the Start of Turn                                 */
/* ---------------------------------------------------------------- */

describe("startGame", () => {
  it("takes the First Player to the turn-1 Main with 2 ready runes, 5 cards and an empty pool", () => {
    const ready = readyGame();
    const first = ready.turn.firstPlayer;
    const { state } = apply(ready, { type: "startGame", seat: first });

    expect(ready.chain.priority).toBeNull();
    expect(state.status).toEqual({ kind: "playing" });
    expect(state.turn.number).toBe(1);
    expect(state.turn.turnPlayer).toBe(first);
    // 312.2.a, 335: Neutral Open State in the Main Phase, so the Turn Player holds Priority.
    expect(state.chain).toEqual({ items: [], priority: first, passes: [] });
    expect(state.turn.phase).toBe("main");
    expect(state.turn.step).toBeNull();
    const runes = runesIn(state, first);
    expect(runes).toHaveLength(2);
    expect(runes.every((id) => !state.cards[id]!.exhausted)).toBe(true);
    expect(state.players[first].hand).toHaveLength(5);
    expect(state.runePools[first]).toEqual(emptyRunePool());
    // The other player did nothing.
    expect(runesIn(state, opponentOf(first))).toHaveLength(0);
    expect(state.players[opponentOf(first)].hand).toHaveLength(4);
    assertConservation(state);
  });

  it("walks the phases in order: awaken, beginning, channel, draw, main", () => {
    const { events } = startedGame();
    const phases = events.flatMap((e) => (e.kind === "phaseStarted" ? [e.phase] : []));
    expect(events.find((e) => e.kind === "turnStarted")).toEqual({
      kind: "turnStarted",
      number: 1,
      turnPlayer: readyGame().turn.firstPlayer,
    });
    expect(phases).toEqual(["awaken", "beginning", "channel", "draw", "main"]);
  });

  it("is accepted only from the First Player, once both mulligans are done", () => {
    const ready = readyGame();
    const second = opponentOf(ready.turn.firstPlayer);
    expect(rejectionCode(ready, { type: "startGame", seat: second })).toBe("not_your_turn");

    const inMulligan = createGame(config(7, MAIN_SIZE), DEFS);
    expect(
      rejectionCode(inMulligan, { type: "startGame", seat: inMulligan.turn.firstPlayer }),
    ).toBe("invalid_phase");

    const { state } = startedGame();
    expect(rejectionCode(state, { type: "startGame", seat: state.turn.firstPlayer })).toBe(
      "invalid_phase",
    );
  });
});

/* ---------------------------------------------------------------- */
/*  endTurn and turn passing                                        */
/* ---------------------------------------------------------------- */

describe("endTurn", () => {
  it("takes the second player to their Main with 3 runes, then 2 on their next turn (487.7)", () => {
    const { state: t1 } = startedGame();
    const first = t1.turn.firstPlayer;
    const second = opponentOf(first);

    const t2 = endTurn(t1).state;
    expect(t2.turn.number).toBe(2);
    expect(t2.turn.turnPlayer).toBe(second);
    expect(t2.turn.phase).toBe("main");
    expect(runesIn(t2, second)).toHaveLength(3);
    expect(t2.players[second].hand).toHaveLength(5);

    const t3 = endTurn(t2).state;
    expect(t3.turn.turnPlayer).toBe(first);
    expect(runesIn(t3, first)).toHaveLength(4);

    const t4 = endTurn(t3).state;
    expect(t4.turn.turnPlayer).toBe(second);
    expect(runesIn(t4, second)).toHaveLength(5);
    assertConservation(t4);
  });

  it("is rejected with not_your_turn from the player who is not the Turn Player", () => {
    const { state } = startedGame();
    const other = opponentOf(state.turn.turnPlayer);
    expect(rejectionCode(state, { type: "endTurn", seat: other })).toBe("not_your_turn");
  });

  it("is rejected while the chain is not empty (316.5.b: only in a Neutral Open State)", () => {
    const { state } = startedGame();
    const seat = state.turn.turnPlayer;
    const withChain = produce(state, (draft) => {
      const card = draft.players[seat].hand.shift()!;
      draft.chain.items.push({
        id: chainItemId("ch0"),
        kind: "card",
        controller: seat,
        status: "finalized",
        sourceId: card,
        payload: { type: "spell" },
      });
    });
    expect(rejectionCode(withChain, { type: "endTurn", seat })).toBe("chain_not_empty");
  });

  it("is rejected before the game starts and outside the Main Phase", () => {
    const ready = readyGame();
    expect(rejectionCode(ready, { type: "endTurn", seat: ready.turn.firstPlayer })).toBe(
      "game_not_started",
    );
    const { state } = startedGame();
    const inDraw = produce(state, (draft) => {
      draft.turn.phase = "draw";
    });
    expect(rejectionCode(inDraw, { type: "endTurn", seat: state.turn.turnPlayer })).toBe(
      "invalid_phase",
    );
  });

  it("walks main, ending (ending step, expiration step), then the next Start of Turn", () => {
    const { state } = startedGame();
    const { events } = endTurn(state);
    const walk = events.flatMap((e) => {
      if (e.kind === "phaseStarted") return [e.phase];
      if (e.kind === "stepStarted") return [`${e.phase}:${e.step}`];
      if (e.kind === "turnStarted") return [`turn ${e.number}`];
      if (e.kind === "cleanup" && e.special === "ending") return ["ending cleanup"];
      return [];
    });
    expect(walk).toEqual([
      "ending",
      "ending:ending",
      "ending:expiration",
      "ending cleanup",
      "turn 2",
      "awaken",
      "beginning",
      "beginning:beginning",
      "beginning:scoring",
      "channel",
      "draw",
      "main",
    ]);
    expect(events).toContainEqual({
      kind: "turnStarted",
      number: 2,
      turnPlayer: opponentOf(state.turn.turnPlayer),
    });
  });

  it("returns to the start of the Expiration Step while items go through FEPR (317.2.f)", () => {
    const { state } = startedGame();
    let fakeItems = 2;
    TURN_HOOKS.expirationStepTriggers = () => {
      if (fakeItems === 0) return false;
      fakeItems -= 1;
      return true;
    };
    const { events } = endTurn(state);
    const ending = events.filter((e) => e.kind === "cleanup" && e.special === "ending");
    expect(ending).toHaveLength(3);
  });

  it("still accepts concede at any time", () => {
    const { state } = startedGame();
    const other = opponentOf(state.turn.turnPlayer);
    const after = apply(state, { type: "concede", seat: other }).state;
    expect(after.status).toEqual({
      kind: "finished",
      winner: state.turn.turnPlayer,
      reason: "concede",
    });
  });
});

/* ---------------------------------------------------------------- */
/*  Awaken                                                          */
/* ---------------------------------------------------------------- */

describe("Awaken Phase (315.1)", () => {
  it("readies the Turn Player's runes, units and legend, not the opponent's", () => {
    const { state: t1 } = startedGame();
    const first = t1.turn.firstPlayer;
    const second = opponentOf(first);
    const t2 = endTurn(t1).state;

    // During the second player's turn, everything on the board is exhausted,
    // with a unit of each player in their base.
    const exhausted = produce(t2, (draft) => {
      for (const seat of SEATS) {
        const unit = draft.players[seat].hand.shift()!;
        draft.players[seat].base.push(unit);
        for (const id of [...draft.players[seat].base, ...draft.players[seat].legendZone]) {
          draft.cards[id]!.exhausted = true;
        }
      }
    });

    const t3 = endTurn(exhausted).state;
    expect(t3.turn.turnPlayer).toBe(first);
    const mine = [...t3.players[first].base, ...t3.players[first].legendZone];
    expect(mine.length).toBeGreaterThan(3);
    expect(mine.every((id) => !t3.cards[id]!.exhausted)).toBe(true);
    const theirs = [...t3.players[second].base, ...t3.players[second].legendZone];
    expect(theirs).toHaveLength(3 + 1 + 1);
    expect(theirs.every((id) => t3.cards[id]!.exhausted)).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  Rune Pools                                                      */
/* ---------------------------------------------------------------- */

/** A plain copy of a pool read inside a hook (it may be a draft or a fresh object). */
const snapshot = (pool: RunePool): RunePool => JSON.parse(JSON.stringify(pool)) as RunePool;

describe("Rune Pools", () => {
  it("lose Energy added in the Main at the end of the turn (317.2.d)", () => {
    const { state } = startedGame();
    const seat = state.turn.turnPlayer;
    const rune = runesIn(state, seat)[0]!;
    const withEnergy = apply(state, {
      type: "activateRune",
      seat,
      runeId: rune,
      ability: "exhaust",
    }).state;
    expect(withEnergy.runePools[seat].energy).toBe(1);

    const seen: { ending?: RunePool; expiration?: RunePool; beginning?: RunePool } = {};
    TURN_HOOKS.expirationStepTriggers = (draft) => {
      seen.expiration = snapshot(draft.runePools[seat]);
      return false;
    };
    TURN_HOOKS.endingStepEffects = (draft) => {
      seen.ending = snapshot(draft.runePools[seat]);
    };
    TURN_HOOKS.beginningStepEffects = (draft) => {
      seen.beginning = snapshot(draft.runePools[seat]);
    };
    endTurn(withEnergy);
    expect(seen.ending?.energy).toBe(1);
    // Emptied by the Ending Special Cleanup (step 3e), inside the Expiration Step.
    expect(seen.expiration).toEqual(emptyRunePool());
    expect(seen.beginning).toEqual(emptyRunePool());
  });

  it("empty at the start of the Main Phase (316.3), before start-of-Main effects", () => {
    const { state } = startedGame();
    const next = opponentOf(state.turn.turnPlayer);
    TURN_HOOKS.beginningStepEffects = (draft) => {
      draft.runePools[next].energy = 3;
      draft.runePools[next].universal = 1;
    };
    let atStartOfMain: RunePool | undefined;
    TURN_HOOKS.startOfMainEffects = (draft) => {
      atStartOfMain = snapshot(draft.runePools[next]);
    };
    const after = endTurn(state).state;
    expect(atStartOfMain).toEqual(emptyRunePool());
    expect(after.runePools[next]).toEqual(emptyRunePool());
  });
});

/* ---------------------------------------------------------------- */
/*  Draw and Burn Out                                               */
/* ---------------------------------------------------------------- */

/** Empty `seat`'s Main Deck: `inTrash` cards go to the trash, the rest to banishment. */
function emptyDeck(state: GameState, seat: Seat, inTrash: number): GameState {
  return produce(state, (draft) => {
    const zones = draft.players[seat];
    zones.trash.push(...zones.mainDeck.splice(0, inTrash));
    zones.banishment.push(...zones.mainDeck.splice(0));
  });
}

describe("Draw Phase and Burn Out (315.4, 432)", () => {
  it("recycles a trash of 3 in rng order, gives the opponent 1 point, then draws 1", () => {
    const { state: t1 } = startedGame();
    const drawer = opponentOf(t1.turn.turnPlayer);
    const prepared = emptyDeck(t1, drawer, 3);
    const trash = defIds(prepared, prepared.players[drawer].trash);
    const handBefore = prepared.players[drawer].hand.length;

    const { state, events } = endTurn(prepared);

    // Nothing else draws from the rng during endTurn, so the order is the
    // shuffle of the trash from the rng as it was.
    const expected = shuffle(prepared.rng, trash).items;
    const drawnDef = expected[0]!;
    expect(state.players[drawer].trash).toHaveLength(0);
    expect(defIds(state, state.players[drawer].mainDeck)).toEqual(expected.slice(1));
    expect(state.players[drawer].hand).toHaveLength(handBefore + 1);
    expect(defIds(state, state.players[drawer].hand)).toContain(drawnDef);
    expect(state.players[opponentOf(drawer)].points).toBe(1);
    expect(state.players[drawer].points).toBe(0);
    expect(events).toContainEqual({
      kind: "burnOut",
      seat: drawer,
      recycled: 3,
      pointTo: opponentOf(drawer),
    });
    const burnOut = events.findIndex((e) => e.kind === "burnOut");
    expect(events[burnOut + 1]).toEqual({
      kind: "pointsGained",
      seat: opponentOf(drawer),
      amount: 1,
    });
    expect(state.turn.phase).toBe("main");
    assertConservation(state);
  });

  it("with deck and trash empty the Draw Phase burns out until the opponent wins at once (432.3)", () => {
    const { state: t1 } = startedGame();
    const drawer = opponentOf(t1.turn.turnPlayer);
    const winner = opponentOf(drawer);
    const prepared = emptyDeck(t1, drawer, 0);
    const hand = prepared.players[drawer].hand;

    const { state, events } = endTurn(prepared);
    expect(state.players[winner].points).toBe(prepared.victoryScore);
    expect(state.players[drawer].hand).toEqual(hand);
    expect(state.status).toEqual({ kind: "finished", winner, reason: "victory" });
    expect(events.filter((e) => e.kind === "burnOut")).toHaveLength(prepared.victoryScore);
    // The win is in the middle of the draw: no Cleanup and no Main Phase after it.
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner, reason: "victory" });
    expect(state.turn.phase).toBe("draw");
    expect(state.pendingTasks).toEqual([]);
    assertConservation(state);
  });

  it("drawCards draws what it can, burns out, then completes the draw (432.1.a)", () => {
    const { state } = startedGame();
    const seat = state.turn.turnPlayer;
    const prepared = produce(emptyDeck(state, seat, 2), (draft) => {
      // One card left on top of the deck, two in the trash.
      draft.players[seat].mainDeck.push(draft.players[seat].banishment.pop()!);
    });
    const handBefore = prepared.players[seat].hand.length;
    const events: GameEvent[] = [];
    const after = produce(prepared, (draft) => {
      expect(drawCards(draft, seat, 2, DEFAULT_RULES, events)).toHaveLength(2);
    });
    expect(after.players[seat].hand).toHaveLength(handBefore + 2);
    expect(after.players[seat].mainDeck).toHaveLength(1);
    expect(after.players[opponentOf(seat)].points).toBe(1);
    expect(events.filter((e) => e.kind === "burnOut")).toHaveLength(1);
    expect(events.filter((e) => e.kind === "pointsGained")).toEqual([
      { kind: "pointsGained", seat: opponentOf(seat), amount: 1 },
    ]);
  });

  it("a first Burn Out that takes the opponent to 8 with the drawer at 7 ends the game in the next Cleanup", () => {
    const { state: t1 } = startedGame();
    const drawer = opponentOf(t1.turn.turnPlayer);
    const winner = opponentOf(drawer);
    // One card in the trash: the draw completes after the Burn Out.
    const prepared = produce(emptyDeck(t1, drawer, 1), (draft) => {
      draft.players[winner].points = 7;
      draft.players[drawer].points = 7;
    });

    const { state, events } = endTurn(prepared);
    expect(state.players[winner].points).toBe(8);
    expect(state.status).toEqual({ kind: "finished", winner, reason: "victory" });
    // The Cleanup of the transition out of the Draw Phase: Main never starts.
    expect(state.turn.phase).toBe("draw");
    const gained = events.findIndex((e) => e.kind === "pointsGained");
    expect(events.slice(gained)).toEqual([
      { kind: "pointsGained", seat: winner, amount: 1 },
      { kind: "cardsDrawn", seat: drawer, cards: state.players[drawer].hand.slice(-1) },
      { kind: "cleanup", special: null, reasons: ["phaseTransition"] },
      { kind: "gameEnded", winner, reason: "victory" },
    ]);
    expect(state.pendingTasks).toEqual([]);
    expect(rejectionCode(state, { type: "endTurn", seat: drawer })).toBe("game_over");
    expect(rejectionCode(state, { type: "concede", seat: drawer })).toBe("game_over");
  });
});

/* ---------------------------------------------------------------- */
/*  Cleanups and determinism                                        */
/* ---------------------------------------------------------------- */

describe("phase transitions (319.2)", () => {
  /** Each phase start is preceded by a phase-transition Cleanup since the previous one. */
  function expectCleanupBetweenPhases(events: GameEvent[]): number {
    let transitions = 0;
    let cleanupSincePhase = false;
    for (const e of events) {
      if (e.kind === "cleanup" && e.special === null && e.reasons.includes("phaseTransition")) {
        cleanupSincePhase = true;
      }
      if (e.kind === "phaseStarted") {
        expect(cleanupSincePhase, `no Cleanup before ${e.phase}`).toBe(true);
        cleanupSincePhase = false;
        transitions += 1;
      }
    }
    return transitions;
  }

  it("runs a Cleanup at every phase transition of startGame and endTurn", () => {
    const { state, events } = startedGame();
    expect(expectCleanupBetweenPhases(events)).toBe(5);
    expect(expectCleanupBetweenPhases(endTurn(state).events)).toBe(6);
  });
});

describe("determinism", () => {
  function playSixTurns(seed: number) {
    // A short deck, so Burn Out (and its shuffle) happens within the 6 turns.
    const defs = buildDefs(6);
    let state = readyGame(seed, 6, defs);
    const log: GameEvent[][] = [];
    let result = apply(state, { type: "startGame", seat: state.turn.firstPlayer }, defs);
    log.push(result.events);
    state = result.state;
    for (let turn = 0; turn < 6; turn++) {
      if (turn === 1) {
        // Discard a card so the trash has something to recycle.
        state = produce(state, (draft) => {
          for (const seat of SEATS) draft.players[seat].trash.push(draft.players[seat].hand.pop()!);
        });
      }
      result = endTurn(state, defs);
      log.push(result.events);
      state = result.state;
    }
    return { state, log };
  }

  it("reaches equal states from the same seed and intents over 6 turns", () => {
    const a = playSixTurns(99);
    const b = playSixTurns(99);
    expect(a.state.turn.number).toBe(7);
    expect(a.log.flat().some((e) => e.kind === "burnOut")).toBe(true);
    expect(b.state).toEqual(a.state);
    expect(b.log).toEqual(a.log);
  });
});
