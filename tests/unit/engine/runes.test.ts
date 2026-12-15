import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  chainItemId,
  channel,
  emptyRunePool,
  emptyRunePools,
  IllegalIntentError,
  payCost,
  type CardInstanceId,
  type Domain,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type RunePool,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const RUNE_DEFS = ["rune", "calmRune", "mindRune"] as const;

/** `makeState` with `seat`'s Rune Deck replaced by `count` runes (ids r0.., defs cycling). */
function withRuneDeck(state: GameState, seat: Seat, count: number): GameState {
  return produce(state, (draft) => {
    for (const id of draft.players[seat].runeDeck) delete draft.cards[id];
    draft.players[seat].runeDeck = [];
    for (let i = 0; i < count; i++) {
      const id = cardInstanceId(`r${seat}${i}`);
      draft.cards[id] = {
        id,
        defId: RUNE_DEFS[i % RUNE_DEFS.length]!,
        owner: seat,
        controller: seat,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[seat].runeDeck.push(id);
    }
  });
}

/** A state where each seat has one Fury rune in its base (`p1rune`, `p2rune`). */
function withRunesInBase(exhausted = false): GameState {
  return produce(makeState(), (draft) => {
    for (const seat of ["p1", "p2"] as const) {
      const id = cardInstanceId(`${seat}rune`);
      draft.cards[id] = {
        id,
        defId: "rune",
        owner: seat,
        controller: seat,
        exhausted,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[seat].base.push(id);
    }
  });
}

function rejectionCode(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

function pool(partial: Partial<Omit<RunePool, "power">> & { power?: Partial<RunePool["power"]> }) {
  const empty = emptyRunePool();
  return {
    energy: partial.energy ?? 0,
    universal: partial.universal ?? 0,
    power: { ...empty.power, ...partial.power },
  } satisfies RunePool;
}

describe("emptyRunePool", () => {
  it("has zero energy, zero universal and zero power of every domain", () => {
    expect(emptyRunePool()).toEqual({
      energy: 0,
      universal: 0,
      power: { fury: 0, calm: 0, mind: 0, body: 0, chaos: 0, order: 0 },
    });
  });

  it("is part of the initial state for both seats", () => {
    const state = makeState();
    expect(state.runePools.p1).toEqual(emptyRunePool());
    expect(state.runePools.p2).toEqual(emptyRunePool());
  });
});

describe("channel (431)", () => {
  it("channel(2) with 12 runes leaves 10 in the Rune Deck and the top 2, ready and in order, in base", () => {
    const state = withRuneDeck(makeState(), "p1", 12);
    const top = state.players.p1.runeDeck.slice(0, 2).map((id) => state.cards[id]!.defId);
    const rest = state.players.p1.runeDeck.slice(2);
    const baseBefore = state.players.p1.base;

    let channeled: CardInstanceId[] = [];
    const next = produce(state, (draft) => {
      channeled = channel(draft, "p1", 2);
    });

    expect(next.players.p1.runeDeck).toEqual(rest);
    expect(next.players.p1.base).toEqual([...baseBefore, ...channeled]);
    expect(channeled).toHaveLength(2);
    expect(channeled.map((id) => next.cards[id]!.defId)).toEqual(top);
    for (const id of channeled) {
      expect(next.cards[id]).toMatchObject({ exhausted: false, controller: "p1", owner: "p1" });
    }
  });

  it("channel(2) with 1 rune in the deck channels 1 and does not throw (431.3)", () => {
    const state = withRuneDeck(makeState(), "p1", 1);
    let channeled: CardInstanceId[] = [];
    const next = produce(state, (draft) => {
      channeled = channel(draft, "p1", 2);
    });
    expect(channeled).toHaveLength(1);
    expect(next.players.p1.runeDeck).toEqual([]);
    expect(next.players.p1.base.at(-1)).toBe(channeled[0]);
  });

  it("channels nothing from an empty Rune Deck", () => {
    const state = withRuneDeck(makeState(), "p1", 0);
    const next = produce(state, (draft) => {
      expect(channel(draft, "p1", 2)).toEqual([]);
    });
    expect(next.players.p1.base).toEqual(state.players.p1.base);
  });

  it("channels exhausted runes when asked", () => {
    const state = withRuneDeck(makeState(), "p2", 3);
    let channeled: CardInstanceId[] = [];
    const next = produce(state, (draft) => {
      channeled = channel(draft, "p2", 2, { exhausted: true });
    });
    for (const id of channeled) expect(next.cards[id]!.exhausted).toBe(true);
    expect(next.players.p2.runeDeck).toHaveLength(1);
  });

  it("only touches the given seat", () => {
    const state = withRuneDeck(withRuneDeck(makeState(), "p1", 3), "p2", 3);
    const next = produce(state, (draft) => {
      channel(draft, "p1", 2);
    });
    expect(next.players.p2).toBe(state.players.p2);
  });

  it("rejects a negative or fractional count as an engine bug", () => {
    const state = withRuneDeck(makeState(), "p1", 3);
    expect(() => produce(state, (draft) => void channel(draft, "p1", -1))).toThrow(RangeError);
    expect(() => produce(state, (draft) => void channel(draft, "p1", 1.5))).toThrow(RangeError);
  });
});

describe("emptyRunePools (166-167)", () => {
  it("empties both seats' pools", () => {
    const state = produce(makeState(), (draft) => {
      draft.runePools.p1 = pool({ energy: 3, universal: 1, power: { fury: 2 } });
      draft.runePools.p2 = pool({ energy: 1, power: { order: 1, calm: 4 } });
    });
    const next = produce(state, (draft) => emptyRunePools(draft));
    expect(next.runePools.p1).toEqual(emptyRunePool());
    expect(next.runePools.p2).toEqual(emptyRunePool());
  });
});

describe("activateRune", () => {
  describe("exhaust (164.2: [E]: Add [1])", () => {
    it("adds 1 Energy and exhausts the rune", () => {
      const state = withRunesInBase();
      const { state: next, events } = applyIntent(
        state,
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "exhaust" },
        DEFS,
      );
      expect(next.runePools.p1).toEqual(pool({ energy: 1 }));
      expect(next.cards[cardInstanceId("p1rune")]!.exhausted).toBe(true);
      expect(next.runePools.p2).toEqual(emptyRunePool());
      expect(next.players.p1.base).toEqual(state.players.p1.base);
      expect(events).toEqual([
        {
          kind: "runeActivated",
          seat: "p1",
          rune: "p1rune",
          ability: "exhaust",
          added: { energy: 1 },
        },
        { kind: "cleanup", special: null, reasons: ["statusChange"] },
      ]);
    });

    it("rejects exhausting the same rune again", () => {
      const once = applyIntent(
        withRunesInBase(),
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "exhaust" },
        DEFS,
      ).state;
      expect(
        rejectionCode(once, {
          type: "activateRune",
          seat: "p1",
          runeId: "p1rune",
          ability: "exhaust",
        }),
      ).toBe("card_exhausted");
    });

    it("does not touch the chain", () => {
      const next = applyIntent(
        withRunesInBase(),
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "exhaust" },
        DEFS,
      ).state;
      expect(next.chain).toEqual({ items: [], priority: "p1", passes: [] });
    });
  });

  describe("recycle (164.2: Recycle this: Add [C])", () => {
    it("adds 1 Fury Power and puts the rune at the bottom of the Rune Deck", () => {
      const state = withRunesInBase();
      const deckBefore = state.players.p1.runeDeck;
      const { state: next, events } = applyIntent(
        state,
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "recycle" },
        DEFS,
      );
      expect(next.runePools.p1).toEqual(pool({ power: { fury: 1 } }));
      expect(next.players.p1.base).not.toContain("p1rune");
      expect(next.players.p1.runeDeck).toHaveLength(deckBefore.length + 1);
      expect(next.players.p1.runeDeck.slice(0, -1)).toEqual(deckBefore);
      const bottom = next.players.p1.runeDeck.at(-1)!;
      expect(next.cards[bottom]).toMatchObject({ defId: "rune", owner: "p1", exhausted: false });
      expect(events).toEqual([
        {
          kind: "runeActivated",
          seat: "p1",
          rune: "p1rune",
          ability: "recycle",
          added: { power: "fury", amount: 1 },
        },
        { kind: "leftBoard", card: "p1rune", owner: "p1" },
        { kind: "cleanup", special: null, reasons: ["boardChange"] },
      ]);
    });

    it("works on an exhausted rune, which goes to the bottom ready (124)", () => {
      const state = withRunesInBase(true);
      const deckBefore = state.players.p1.runeDeck;
      const next = applyIntent(
        state,
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "recycle" },
        DEFS,
      ).state;
      expect(next.runePools.p1).toEqual(pool({ power: { fury: 1 } }));
      expect(next.players.p1.base).not.toContain("p1rune");
      expect(next.players.p1.runeDeck).toHaveLength(deckBefore.length + 1);
      expect(next.players.p1.runeDeck.slice(0, -1)).toEqual(deckBefore);
      const bottom = next.players.p1.runeDeck.at(-1)!;
      expect(bottom).not.toBe("p1rune");
      expect(next.cards[bottom]).toMatchObject({ defId: "rune", exhausted: false });
    });

    it("adds Power of the rune's own domain", () => {
      const state = produce(withRunesInBase(), (draft) => {
        draft.cards[cardInstanceId("p1rune")]!.defId = "calmRune";
      });
      const next = applyIntent(
        state,
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "recycle" },
        DEFS,
      ).state;
      expect(next.runePools.p1).toEqual(pool({ power: { calm: 1 } }));
    });

    it("accumulates with what is already in the pool", () => {
      const state = produce(withRunesInBase(), (draft) => {
        draft.runePools.p1 = pool({ energy: 2, power: { fury: 1 } });
      });
      const next = applyIntent(
        state,
        { type: "activateRune", seat: "p1", runeId: "p1rune", ability: "recycle" },
        DEFS,
      ).state;
      expect(next.runePools.p1).toEqual(pool({ energy: 2, power: { fury: 2 } }));
    });
  });

  describe("Priority (312.1, 316.5.b, 411.1)", () => {
    it("rejects a rune activation from the player without Priority", () => {
      expect(
        rejectionCode(withRunesInBase(), {
          type: "activateRune",
          seat: "p2",
          runeId: "p2rune",
          ability: "exhaust",
        }),
      ).toBe("no_priority");
    });

    it("accepts it from the non-Turn Player while they hold Priority on a Closed chain", () => {
      const closed = produce(withRunesInBase(), (draft) => {
        draft.chain.items.push({
          id: chainItemId("ch99"),
          kind: "ability",
          controller: "p1",
          status: "finalized",
          payload: { type: "anything" },
        });
        draft.chain.priority = "p2";
      });
      const next = applyIntent(
        closed,
        { type: "activateRune", seat: "p2", runeId: "p2rune", ability: "exhaust" },
        DEFS,
      ).state;
      expect(next.runePools.p2).toEqual(pool({ energy: 1 }));
      expect(next.chain.priority).toBe("p2");
    });

    it("rejects it before the game starts", () => {
      const setup = produce(withRunesInBase(), (draft) => {
        draft.status = { kind: "setup" };
      });
      expect(
        rejectionCode(setup, {
          type: "activateRune",
          seat: "p1",
          runeId: "p1rune",
          ability: "exhaust",
        }),
      ).toBe("game_not_started");
    });
  });

  describe("rejections", () => {
    it.each(["exhaust", "recycle"] as const)(
      "rejects %s on another player's rune (191.4)",
      (ability) => {
        const state = withRunesInBase();
        expect(
          rejectionCode(state, { type: "activateRune", seat: "p1", runeId: "p2rune", ability }),
        ).toBe("not_controller");
      },
    );

    it("rejects a rune controlled by the other player even if the seat owns it", () => {
      const state = produce(withRunesInBase(), (draft) => {
        const id = cardInstanceId("p1rune");
        draft.cards[id]!.controller = "p2";
        draft.players.p1.base = draft.players.p1.base.filter((c) => c !== id);
        draft.players.p2.base.push(id);
      });
      expect(
        rejectionCode(state, {
          type: "activateRune",
          seat: "p1",
          runeId: "p1rune",
          ability: "exhaust",
        }),
      ).toBe("not_controller");
    });

    it("rejects an unknown card", () => {
      expect(
        rejectionCode(withRunesInBase(), {
          type: "activateRune",
          seat: "p1",
          runeId: "nope",
          ability: "exhaust",
        }),
      ).toBe("card_not_found");
    });

    it("rejects a card that is not a rune", () => {
      expect(
        rejectionCode(withRunesInBase(), {
          type: "activateRune",
          seat: "p1",
          runeId: "c5",
          ability: "exhaust",
        }),
      ).toBe("invalid_target");
    });

    it("rejects a rune that is not on the board (still in the Rune Deck)", () => {
      expect(
        rejectionCode(makeState(), {
          type: "activateRune",
          seat: "p1",
          runeId: "c4",
          ability: "recycle",
        }),
      ).toBe("invalid_target");
    });

    it("rejects an unknown ability as invalid_intent", () => {
      expect(
        rejectionCode(withRunesInBase(), {
          type: "activateRune",
          seat: "p1",
          runeId: "p1rune",
          ability: "tap",
        } as unknown as IntentInput),
      ).toBe("invalid_intent");
    });

    it("leaves the state untouched on a rejection", () => {
      const state = withRunesInBase(true);
      const snapshot = structuredClone(state);
      expect(
        rejectionCode(state, {
          type: "activateRune",
          seat: "p1",
          runeId: "p1rune",
          ability: "exhaust",
        }),
      ).toBe("card_exhausted");
      expect(state).toEqual(snapshot);
    });
  });
});

describe("payCost (131, 163.2.b, 356.6, 357.1)", () => {
  function expectPool(result: RunePool | IllegalIntentError): RunePool {
    expect(result).not.toBeInstanceOf(IllegalIntentError);
    return result as RunePool;
  }

  it("{2, [R]} with {energy: 2, R: 1} empties the pool", () => {
    const result = payCost(pool({ energy: 2, power: { fury: 1 } }), {
      energy: 2,
      power: ["fury"],
    });
    expect(expectPool(result)).toEqual(emptyRunePool());
  });

  it("{1, [R]} with {energy: 1, G: 1} fails", () => {
    const result = payCost(pool({ energy: 1, power: { calm: 1 } }), {
      energy: 1,
      power: ["fury"],
    });
    expect(result).toBeInstanceOf(IllegalIntentError);
    expect((result as IllegalIntentError).code).toBe("cannot_pay_cost");
  });

  it("{1, [R]} with {energy: 1, universal: 1} pays with the universal Power", () => {
    const result = payCost(pool({ energy: 1, universal: 1 }), { energy: 1, power: ["fury"] });
    expect(expectPool(result)).toEqual(emptyRunePool());
  });

  it("does not mutate the input pool or cost", () => {
    const input = Object.freeze(pool({ energy: 2, universal: 1, power: { fury: 1 } }));
    const snapshot = structuredClone(input);
    const cost = { energy: 1, power: ["fury", "fury"] as Domain[] };
    const result = payCost(input, cost);
    expect(input).toEqual(snapshot);
    expect(cost).toEqual({ energy: 1, power: ["fury", "fury"] });
    expect(expectPool(result)).toEqual(pool({ energy: 1 }));
  });

  it("spends the domain's own Power before universal Power", () => {
    const result = payCost(pool({ universal: 1, power: { fury: 1 } }), {
      energy: 0,
      power: ["fury"],
    });
    expect(expectPool(result)).toEqual(pool({ universal: 1 }));
  });

  it("covers a shortfall across domains with universal Power", () => {
    const result = payCost(pool({ universal: 2, power: { fury: 1, calm: 1 } }), {
      energy: 0,
      power: ["fury", "fury", "calm", "mind"],
    });
    expect(expectPool(result)).toEqual(emptyRunePool());
  });

  it("fails when universal Power is not enough for the shortfall", () => {
    const result = payCost(pool({ universal: 1 }), { energy: 0, power: ["fury", "calm"] });
    expect(result).toBeInstanceOf(IllegalIntentError);
  });

  it("fails on missing Energy; Power never pays Energy", () => {
    const result = payCost(pool({ energy: 1, universal: 3, power: { fury: 3 } }), {
      energy: 2,
      power: [],
    });
    expect(result).toBeInstanceOf(IllegalIntentError);
    expect((result as IllegalIntentError).code).toBe("cannot_pay_cost");
  });

  it("a zero cost returns an equal pool", () => {
    const input = pool({ energy: 1, power: { body: 1 } });
    expect(expectPool(payCost(input, { energy: 0, power: [] }))).toEqual(input);
  });

  it("never pays below 0 Energy (357.1)", () => {
    const input = pool({ energy: 1 });
    expect(expectPool(payCost(input, { energy: -2, power: [] }))).toEqual(input);
  });

  it("rejects an unknown domain in the cost as an engine bug", () => {
    const cost = { energy: 0, power: ["void"] as unknown as Domain[] };
    expect(() => payCost(pool({ universal: 5 }), cost)).toThrow(RangeError);
  });

  it("rejects a fractional energy cost as an engine bug", () => {
    expect(() => payCost(pool({ energy: 2 }), { energy: 1.5, power: [] })).toThrow(RangeError);
  });
});
