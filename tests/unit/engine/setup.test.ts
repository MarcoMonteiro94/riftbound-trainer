import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  emptyRunePool,
  gameConfigSchema,
  GameConfigError,
  IllegalIntentError,
  projectSpectatorState,
  projectState,
  recycle,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { produce } from "immer";

/* ---------------------------------------------------------------- */
/*  Fixtures                                                        */
/* ---------------------------------------------------------------- */

const MAIN_SIZE = 40;

function def(id: string, type: CardDefinition["type"]): CardDefinition {
  return { id, name: id, type, domains: [], energyCost: 0, powerCost: [], tags: [] };
}

/**
 * Every main deck card has its own definition so a test can follow a card
 * across moves (moving through a non-board zone renews the instance id, 124).
 */
function buildDefs(): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = {};
  for (const seat of SEATS) {
    defs[`${seat}-legend`] = def(`${seat}-legend`, "legend");
    defs[`${seat}-champion`] = def(`${seat}-champion`, "unit");
    for (let i = 0; i < MAIN_SIZE; i++) defs[`${seat}-m${i}`] = def(`${seat}-m${i}`, "unit");
    for (let i = 0; i < 12; i++) defs[`${seat}-r${i}`] = def(`${seat}-r${i}`, "rune");
    for (let i = 0; i < 3; i++) defs[`${seat}-bf${i}`] = def(`${seat}-bf${i}`, "battlefield");
  }
  return defs;
}

const DEFS = buildDefs();

function deckConfig(seat: Seat) {
  return {
    legend: `${seat}-legend`,
    champion: `${seat}-champion`,
    mainDeck: Array.from({ length: MAIN_SIZE }, (_, i) => `${seat}-m${i}`),
    runeDeck: Array.from({ length: 12 }, (_, i) => `${seat}-r${i}`),
    battlefields: [0, 1, 2].map((i) => `${seat}-bf${i}`),
  };
}

function config(seed = 1): GameConfigInput {
  return { seed, mode: "duel", players: { p1: deckConfig("p1"), p2: deckConfig("p2") } };
}

const defIdOf = (state: GameState, id: CardInstanceId) => state.cards[id]!.defId;
const defIds = (state: GameState, ids: readonly CardInstanceId[]) =>
  ids.map((id) => defIdOf(state, id));

function rejectionCode(state: GameState, intent: unknown): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent as IntentInput, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

/* ---------------------------------------------------------------- */
/*  createGame                                                      */
/* ---------------------------------------------------------------- */

describe("createGame (110-118, 487)", () => {
  it("is deterministic: the same config builds equal states", () => {
    expect(createGame(config(7), DEFS)).toEqual(createGame(config(7), DEFS));
  });

  it("varies the first player and the deck order across seeds", () => {
    const states = Array.from({ length: 12 }, (_, seed) => createGame(config(seed), DEFS));
    const firstPlayers = new Set(states.map((s) => s.turn.firstPlayer));
    expect(firstPlayers).toEqual(new Set(["p1", "p2"]));
    const mainOrders = new Set(
      states.map((s) => defIds(s, [...s.players.p1.hand, ...s.players.p1.mainDeck]).join(",")),
    );
    expect(mainOrders.size).toBeGreaterThan(1);
    const runeOrders = new Set(states.map((s) => defIds(s, s.players.p1.runeDeck).join(",")));
    expect(runeOrders.size).toBeGreaterThan(1);
    const battlefields = new Set(
      states.map((s) => s.battlefields.map((bf) => defIdOf(s, bf.card)).join(",")),
    );
    expect(battlefields.size).toBeGreaterThan(1);
  });

  it("lays out each player's zones as setup requires", () => {
    const state = createGame(config(3), DEFS);
    for (const seat of SEATS) {
      const zones = state.players[seat];
      expect(zones.hand).toHaveLength(4);
      expect(defIds(state, zones.legendZone)).toEqual([`${seat}-legend`]);
      expect(defIds(state, zones.championZone)).toEqual([`${seat}-champion`]);
      expect(zones.mainDeck).toHaveLength(MAIN_SIZE - 4);
      expect(zones.runeDeck).toHaveLength(12);
      expect(zones.base).toEqual([]);
      expect(zones.trash).toEqual([]);
      expect(zones.points).toBe(0);
      // The hand and the deck hold the whole main deck, each card once.
      expect(defIds(state, [...zones.hand, ...zones.mainDeck]).sort()).toEqual(
        deckConfig(seat).mainDeck.sort(),
      );
      expect(defIds(state, zones.runeDeck).sort()).toEqual(deckConfig(seat).runeDeck.sort());
      for (const id of [...zones.hand, ...zones.mainDeck, ...zones.legendZone]) {
        expect(state.cards[id]!.owner).toBe(seat);
        expect(state.cards[id]!.controller).toBe(seat);
      }
    }
    assertConservation(state);
  });

  it("puts 2 battlefields in play, one chosen at random from each player's 3 (487.4-487.5)", () => {
    const state = createGame(config(3), DEFS);
    expect(state.battlefields).toHaveLength(2);
    const owners = state.battlefields.map((bf) => state.cards[bf.card]!.owner).sort();
    expect(owners).toEqual(["p1", "p2"]);
    for (const bf of state.battlefields) {
      const card = state.cards[bf.card]!;
      expect(deckConfig(card.owner).battlefields).toContain(card.defId);
      expect(bf.units).toEqual([]);
      expect(bf.facedown).toBeNull();
    }
    // The battlefields left out are not in the game.
    expect(Object.keys(state.cards)).toHaveLength(2 * (1 + 1 + MAIN_SIZE + 12) + 2);
  });

  it("starts in the mulligan phase with the first player to choose (117, 118)", () => {
    const state = createGame(config(3), DEFS);
    expect(state.status).toEqual({ kind: "setup" });
    expect(state.turn.phase).toBe("mulligan");
    expect(state.turn.mulliganPending).toEqual({ p1: true, p2: true });
    expect(state.turn.firstPlayer).toBe(state.turn.turnPlayer);
    expect(state.turn.number).toBe(0);
    expect(state.seq).toBe(0);
    expect(state.victoryScore).toBe(8);
    expect(state.chain).toEqual({ items: [], priority: null, passes: [] });
    for (const seat of SEATS) expect(state.runePools[seat]).toEqual(emptyRunePool());
  });

  it("does not mutate the config it receives", () => {
    const input = config(5);
    const snapshot = structuredClone(input);
    createGame(input, DEFS);
    expect(input).toEqual(snapshot);
  });

  it("rejects a definition id missing from the definitions or of the wrong type", () => {
    const unknown = config();
    unknown.players.p1.mainDeck[0] = "nope";
    expect(() => createGame(unknown, DEFS)).toThrow(GameConfigError);

    const runeAsBattlefield = config();
    runeAsBattlefield.players.p2.battlefields[0] = "p2-r0";
    expect(() => createGame(runeAsBattlefield, DEFS)).toThrow(GameConfigError);

    const unitAsLegend = config();
    unitAsLegend.players.p1.legend = "p1-m0";
    expect(() => createGame(unitAsLegend, DEFS)).toThrow(GameConfigError);
  });
});

describe("gameConfigSchema (103.2-103.5)", () => {
  it("accepts a well-formed duel config", () => {
    expect(gameConfigSchema.safeParse(config()).success).toBe(true);
  });

  it.each([11, 13])("rejects a rune deck of %i runes", (count) => {
    const bad = config();
    bad.players.p1.runeDeck = Array.from({ length: count }, (_, i) => `p1-r${i % 12}`);
    expect(gameConfigSchema.safeParse(bad).success).toBe(false);
    expect(() => createGame(bad, DEFS)).toThrow();
  });

  it.each([2, 4])("rejects %i battlefields", (count) => {
    const bad = config();
    bad.players.p2.battlefields = Array.from({ length: count }, (_, i) => `p2-bf${i % 3}`);
    expect(gameConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects another mode, a missing seat and a non-integer seed", () => {
    expect(gameConfigSchema.safeParse({ ...config(), mode: "ffa" }).success).toBe(false);
    const { p1 } = config().players;
    expect(gameConfigSchema.safeParse({ ...config(), players: { p1 } }).success).toBe(false);
    expect(gameConfigSchema.safeParse({ ...config(), seed: 1.5 }).success).toBe(false);
  });

  it("rejects a main deck too small to draw the opening hand and a full mulligan", () => {
    const bad = config();
    bad.players.p1.mainDeck = bad.players.p1.mainDeck.slice(0, 5);
    expect(gameConfigSchema.safeParse(bad).success).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  mulligan                                                        */
/* ---------------------------------------------------------------- */

describe("mulligan (117, #1030)", () => {
  const start = () => createGame(config(11), DEFS);
  const cardsOf = (state: GameState, seat: Seat) => state.players[seat].hand;

  it("rejects 3 cards as invalid_intent", () => {
    const state = start();
    const cardIds = cardsOf(state, "p1").slice(0, 3);
    expect(rejectionCode(state, { type: "mulligan", seat: "p1", cardIds })).toBe("invalid_intent");
  });

  it("rejects a card that is not in the player's hand as invalid_intent", () => {
    const state = start();
    const cases = [
      [state.players.p1.mainDeck[0]!],
      [state.players.p2.hand[0]!],
      ["c9999"],
      [state.players.p1.hand[0]!, state.players.p1.hand[0]!],
    ];
    for (const cardIds of cases) {
      expect(rejectionCode(state, { type: "mulligan", seat: "p1", cardIds })).toBe(
        "invalid_intent",
      );
    }
  });

  it("leaves the state and rng untouched when rejected", () => {
    const state = start();
    const snapshot = structuredClone(state);
    const cardIds = [state.players.p1.hand[0]!, state.players.p1.mainDeck[0]!];
    expect(rejectionCode(state, { type: "mulligan", seat: "p1", cardIds })).toBe("invalid_intent");
    expect(state).toEqual(snapshot);
  });

  it("allows both seats to choose in any order and rejects a duplicate choice", () => {
    const state = start();
    const once = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS).state;
    expect(once.turn.phase).toBe("mulligan");
    expect(once.turn.mulliganPending).toEqual({ p1: false, p2: true });
    const snapshot = structuredClone(once);
    expect(rejectionCode(once, { type: "mulligan", seat: "p1", cardIds: [] })).toBe(
      "invalid_intent",
    );
    expect(once).toEqual(snapshot);
    expect(
      applyIntent(once, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS).state.turn.phase,
    ).toBe("ready");
  });

  it("rejects a mulligan once the phase is over as invalid_phase", () => {
    let state = start();
    state = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS).state;
    state = applyIntent(state, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS).state;
    expect(rejectionCode(state, { type: "mulligan", seat: "p1", cardIds: [] })).toBe(
      "invalid_phase",
    );
  });

  it("keeps the first choice hidden: no swap yet, no count, identical projection for either choice", () => {
    const state = start();
    const p1Cards = cardsOf(state, "p1").slice(0, 2);
    const chosen = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: p1Cards }, DEFS);
    expect(chosen.events).toEqual([{ kind: "mulliganChosen", seat: "p1" }]);
    // Nothing moved while the other seat has not chosen yet.
    expect(chosen.state.players.p1).toEqual(state.players.p1);
    expect(chosen.state.players.p2).toEqual(state.players.p2);
    expect(chosen.state.rng).toEqual(state.rng);
    expect(chosen.state.hiddenMulligan).toEqual({ p1: p1Cards });

    const kept = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS);
    for (const viewer of SEATS) {
      expect(JSON.stringify(projectState(chosen.state, viewer))).not.toContain("hiddenMulligan");
      expect(JSON.stringify(projectState(chosen.state, viewer))).toBe(
        JSON.stringify(projectState(kept.state, viewer)),
      );
    }
    expect(JSON.stringify(projectSpectatorState(chosen.state))).not.toContain("hiddenMulligan");
    expect(JSON.stringify(projectSpectatorState(chosen.state))).toBe(
      JSON.stringify(projectSpectatorState(kept.state)),
    );
  });

  it("with 2 cards: resolves after both locked in; hand stays at 4, set-aside to bottom, draws from top", () => {
    const state = start();
    const before = state.players.p1;
    const setAside = defIds(state, before.hand.slice(0, 2));
    const kept = defIds(state, before.hand.slice(2));
    const top = defIds(state, before.mainDeck.slice(0, 2));
    const rest = defIds(state, before.mainDeck.slice(2));

    const first = applyIntent(
      state,
      { type: "mulligan", seat: "p1", cardIds: before.hand.slice(0, 2) },
      DEFS,
    );
    const second = applyIntent(first.state, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS);
    const after = second.state.players.p1;

    expect(second.events).toEqual([
      { kind: "mulliganChosen", seat: "p2" },
      { kind: "mulligan", seat: "p1", count: 2 },
      { kind: "mulligan", seat: "p2", count: 0 },
    ]);
    expect(after.hand).toHaveLength(4);
    expect(defIds(second.state, after.hand).sort()).toEqual([...kept, ...top].sort());
    expect(after.mainDeck).toHaveLength(before.mainDeck.length);
    expect(defIds(second.state, after.mainDeck.slice(0, -2))).toEqual(rest);
    expect(defIds(second.state, after.mainDeck.slice(-2)).sort()).toEqual([...setAside].sort());
    assertConservation(second.state);
    // The opponent's hand and deck were not touched by p1's swap.
    expect(second.state.players.p2).toEqual(state.players.p2);
  });

  it("with 0 cards keeps the hands and the deck as they were", () => {
    const state = start();
    const first = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS);
    const second = applyIntent(first.state, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS);
    expect(second.state.players.p1).toEqual(state.players.p1);
    expect(second.state.players.p2).toEqual(state.players.p2);
    expect(second.state.rng).toEqual(state.rng);
    expect(second.events).toEqual([
      { kind: "mulliganChosen", seat: "p2" },
      { kind: "mulligan", seat: "p1", count: 0 },
      { kind: "mulligan", seat: "p2", count: 0 },
    ]);
  });

  it("produces the same state whichever seat sends its choice first, and keeps the First Player", () => {
    const state = start();
    const p1Choice = state.players.p1.hand.slice(0, 2);
    const p2Choice = state.players.p2.hand.slice(1, 3);
    const run = (order: readonly Seat[]) => {
      let next = state;
      for (const seat of order) {
        next = applyIntent(
          next,
          { type: "mulligan", seat, cardIds: seat === "p1" ? p1Choice : p2Choice },
          DEFS,
        ).state;
      }
      return next;
    };
    const p1First = run(["p1", "p2"]);
    const p2First = run(["p2", "p1"]);
    expect(p1First).toEqual(p2First);
    expect(p1First.turn.phase).toBe("ready");
    expect(p1First.turn.mulliganPending).toEqual({ p1: false, p2: false });
    expect(p1First.turn.firstPlayer).toBe(state.turn.firstPlayer);
    expect(p1First.turn.turnPlayer).toBe(state.turn.firstPlayer);
    expect(p1First.seq).toBe(2);
    expect(p1First.hiddenMulligan).toBeUndefined();
    for (const seat of SEATS) expect(p1First.players[seat].hand).toHaveLength(4);
    assertConservation(p1First);
  });

  it("replays identically from the same config and intents", () => {
    const state = start();
    const p1Choice = state.players.p1.hand.slice(1, 3);
    const p2Choice = state.players.p2.hand.slice(0, 1);
    const run = () => {
      let next = state;
      next = applyIntent(next, { type: "mulligan", seat: "p1", cardIds: p1Choice }, DEFS).state;
      next = applyIntent(next, { type: "mulligan", seat: "p2", cardIds: p2Choice }, DEFS).state;
      return next;
    };
    expect(run()).toEqual(run());
  });
});

/* ---------------------------------------------------------------- */
/*  recycle                                                         */
/* ---------------------------------------------------------------- */

describe("recycle (417)", () => {
  it("puts main deck cards on the bottom in an order drawn from the rng (417.1.a, 417.5)", () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const state = createGame(config(seed), DEFS);
      const hand = state.players.p1.hand;
      const deckBefore = defIds(state, state.players.p1.mainDeck);
      const next = produce(state, (draft) => {
        recycle(draft, "p1", hand, DEFS);
      });
      const deck = defIds(next, next.players.p1.mainDeck);
      expect(next.players.p1.hand).toEqual([]);
      expect(deck.slice(0, deckBefore.length)).toEqual(deckBefore);
      const bottom = deck.slice(deckBefore.length);
      expect([...bottom].sort()).toEqual(defIds(state, hand).sort());
      // Same cards, possibly another order: normalise by the hand order.
      orders.add(bottom.map((d) => defIds(state, hand).indexOf(d)).join(","));
      expect(next.rng).not.toEqual(state.rng);
      assertConservation(next);
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("puts runes on the bottom of the Rune Deck in the order given by the owner (417.5.a)", () => {
    const state = createGame(config(2), DEFS);
    const runes = state.players.p2.runeDeck;
    const chosen = [runes[0]!, runes[3]!, runes[1]!];
    const next = produce(state, (draft) => {
      recycle(draft, "p2", chosen, DEFS);
    });
    const deck = defIds(next, next.players.p2.runeDeck);
    expect(deck).toHaveLength(12);
    expect(deck.slice(-3)).toEqual(defIds(state, chosen));
    expect(next.rng).toEqual(state.rng);
    assertConservation(next);
  });

  it("throws on a card the seat does not own", () => {
    const state = createGame(config(2), DEFS);
    expect(() =>
      produce(state, (draft) => {
        recycle(draft, "p1", [state.players.p2.hand[0]!], DEFS);
      }),
    ).toThrow();
  });
});
