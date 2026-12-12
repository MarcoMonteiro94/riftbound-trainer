import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  emptyRunePool,
  gameConfigSchema,
  GameConfigError,
  IllegalIntentError,
  recycle,
  SEATS,
  opponentOf,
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
    expect(state.turn.mulliganSeat).toBe(state.turn.turnPlayer);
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

describe("mulligan (117)", () => {
  const start = () => createGame(config(11), DEFS);

  it("rejects 3 cards as invalid_intent", () => {
    const state = start();
    const seat = state.turn.mulliganSeat!;
    const cardIds = state.players[seat].hand.slice(0, 3);
    expect(rejectionCode(state, { type: "mulligan", seat, cardIds })).toBe("invalid_intent");
  });

  it("rejects a card that is not in the player's hand as invalid_intent", () => {
    const state = start();
    const seat = state.turn.mulliganSeat!;
    const other = opponentOf(seat);
    const cases = [
      [state.players[seat].mainDeck[0]!],
      [state.players[other].hand[0]!],
      ["c9999"],
      [state.players[seat].hand[0]!, state.players[seat].hand[0]!],
    ];
    for (const cardIds of cases) {
      expect(rejectionCode(state, { type: "mulligan", seat, cardIds })).toBe("invalid_intent");
    }
  });

  it("leaves the state and rng untouched when rejected", () => {
    const state = start();
    const snapshot = structuredClone(state);
    const seat = state.turn.mulliganSeat!;
    const cardIds = [state.players[seat].hand[0]!, state.players[seat].mainDeck[0]!];
    expect(rejectionCode(state, { type: "mulligan", seat, cardIds })).toBe("invalid_intent");
    expect(state).toEqual(snapshot);
  });

  it("rejects the player whose turn it is not to choose as not_your_turn", () => {
    const state = start();
    const other = opponentOf(state.turn.mulliganSeat!);
    expect(rejectionCode(state, { type: "mulligan", seat: other, cardIds: [] })).toBe(
      "not_your_turn",
    );
  });

  it("rejects a mulligan once the phase is over as invalid_phase", () => {
    let state = start();
    const first = state.turn.mulliganSeat!;
    state = applyIntent(state, { type: "mulligan", seat: first, cardIds: [] }, DEFS).state;
    state = applyIntent(
      state,
      { type: "mulligan", seat: opponentOf(first), cardIds: [] },
      DEFS,
    ).state;
    expect(rejectionCode(state, { type: "mulligan", seat: first, cardIds: [] })).toBe(
      "invalid_phase",
    );
  });

  it("with 2 cards: hand stays at 4, the set-aside cards go to the bottom, draws come from the top", () => {
    const state = start();
    const seat = state.turn.mulliganSeat!;
    const before = state.players[seat];
    const setAside = defIds(state, before.hand.slice(0, 2));
    const kept = defIds(state, before.hand.slice(2));
    const top = defIds(state, before.mainDeck.slice(0, 2));
    const rest = defIds(state, before.mainDeck.slice(2));

    const result = applyIntent(
      state,
      { type: "mulligan", seat, cardIds: before.hand.slice(0, 2) },
      DEFS,
    );
    const after = result.state.players[seat];

    expect(after.hand).toHaveLength(4);
    expect(defIds(result.state, after.hand).sort()).toEqual([...kept, ...top].sort());
    expect(after.mainDeck).toHaveLength(before.mainDeck.length);
    expect(defIds(result.state, after.mainDeck.slice(0, -2))).toEqual(rest);
    expect(defIds(result.state, after.mainDeck.slice(-2)).sort()).toEqual([...setAside].sort());
    expect(result.events).toEqual([{ kind: "mulligan", seat, count: 2 }]);
    assertConservation(result.state);
    // The opponent's zones are untouched.
    expect(result.state.players[opponentOf(seat)]).toEqual(state.players[opponentOf(seat)]);
  });

  it("with 0 cards keeps the hand and the deck as they were", () => {
    const state = start();
    const seat = state.turn.mulliganSeat!;
    const result = applyIntent(state, { type: "mulligan", seat, cardIds: [] }, DEFS);
    expect(result.state.players[seat]).toEqual(state.players[seat]);
    expect(result.state.rng).toEqual(state.rng);
  });

  it("goes first player, then the other, then ready (117, 118)", () => {
    let state = start();
    const first = state.turn.firstPlayer;
    expect(state.turn.mulliganSeat).toBe(first);

    state = applyIntent(
      state,
      { type: "mulligan", seat: first, cardIds: state.players[first].hand.slice(0, 1) },
      DEFS,
    ).state;
    expect(state.turn.phase).toBe("mulligan");
    expect(state.turn.mulliganSeat).toBe(opponentOf(first));

    state = applyIntent(
      state,
      {
        type: "mulligan",
        seat: opponentOf(first),
        cardIds: state.players[opponentOf(first)].hand.slice(0, 2),
      },
      DEFS,
    ).state;
    expect(state.turn.phase).toBe("ready");
    expect(state.turn.mulliganSeat).toBeNull();
    expect(state.turn.turnPlayer).toBe(first);
    expect(state.seq).toBe(2);
    for (const seat of SEATS) expect(state.players[seat].hand).toHaveLength(4);
    assertConservation(state);
  });

  it("replays identically from the same config and intents", () => {
    const run = () => {
      let state = start();
      const seat = state.turn.mulliganSeat!;
      state = applyIntent(
        state,
        { type: "mulligan", seat, cardIds: state.players[seat].hand.slice(1, 3) },
        DEFS,
      ).state;
      return state;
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
