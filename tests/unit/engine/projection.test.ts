import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  assertConservation,
  cardInstanceId,
  chainItemId,
  HIDDEN_DEF_ID,
  IllegalIntentError,
  isHandle,
  projectState,
  resolveHandles,
  SEATS,
  seedRng,
  shuffle,
  visibleCards,
  type CardInstance,
  type CardInstanceId,
  type GameState,
  type PlayerZones,
  type Seat,
} from "@/lib/sim/engine";
import { makeState } from "./fixtures";

const id = cardInstanceId;

/**
 * `makeState` plus a card in every public zone, a second battlefield with a
 * unit, a facedown card controlled by p2 and a card on the chain.
 */
function richState(seed = 42): GameState {
  const base = makeState(seed);
  const cards: Record<string, CardInstance> = { ...base.cards };
  let next = base.nextInstance;
  const add = (defId: string, owner: Seat, controller: Seat = owner): CardInstanceId => {
    const cid = id(`c${next++}`);
    cards[cid] = {
      id: cid,
      defId,
      owner,
      controller,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    return cid;
  };
  const extend = (seat: Seat): PlayerZones => {
    const zones = base.players[seat];
    return {
      ...zones,
      mainDeck: [...zones.mainDeck, add("unit", seat), add("unit", seat), add("unit", seat)],
      runeDeck: [...zones.runeDeck, add("rune", seat), add("rune", seat)],
      hand: [...zones.hand, add("unit", seat), add("unit", seat)],
      trash: [add("unit", seat)],
      banishment: [add("unit", seat)],
      championZone: [add("unit", seat)],
      legendZone: [add("unit", seat)],
    };
  };
  const p1 = extend("p1");
  const p2 = extend("p2");
  const bf2 = add("battlefield", "p2");
  const bf2Unit = add("unit", "p2");
  const facedown = add("unit", "p2");
  const bf1Unit = add("unit", "p1");
  const onChain = add("unit", "p1");
  return {
    ...base,
    nextInstance: next,
    cards,
    players: { p1, p2 },
    battlefields: [
      { ...base.battlefields[0]!, units: [bf1Unit] },
      {
        card: bf2,
        owner: "p2",
        controller: "p2",
        contestedBy: null,
        units: [bf2Unit],
        gear: [],
        facedown,
        staged: { showdown: false, combat: false },
      },
    ],
    chain: {
      ...base.chain,
      items: [
        {
          id: chainItemId("ch0"),
          kind: "card",
          controller: "p1",
          status: "finalized",
          sourceId: onChain,
          payload: { type: "spell" },
        },
      ],
    },
  };
}

const facedownOf = (state: GameState) => state.battlefields[1]!.facedown!;

function withZone(
  state: GameState,
  seat: Seat,
  zone: keyof Omit<PlayerZones, "points">,
  ids: readonly CardInstanceId[],
): GameState {
  return {
    ...state,
    players: { ...state.players, [seat]: { ...state.players[seat], [zone]: ids } },
  };
}

describe("projectState: hands", () => {
  it("shows p1 its own hand and hides p2's, preserving both sizes", () => {
    const state = richState();
    const view = projectState(state, "p1");

    expect(view.players.p1.hand).toEqual(state.players.p1.hand);
    for (const cid of view.players.p1.hand) expect(view.cards[cid]).toEqual(state.cards[cid]);

    expect(view.players.p2.hand).toHaveLength(state.players.p2.hand.length);
    view.players.p2.hand.forEach((handle, index) => {
      expect(handle).toBe(`?p2:hand:${index}`);
      expect(isHandle(handle)).toBe(true);
      expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID, owner: "p2" });
    });
    for (const real of state.players.p2.hand) expect(view.cards[real]).toBeUndefined();
  });

  it("mirrors for p2", () => {
    const state = richState();
    const view = projectState(state, "p2");
    expect(view.players.p2.hand).toEqual(state.players.p2.hand);
    expect(view.players.p1.hand.every(isHandle)).toBe(true);
    expect(view.players.p1.hand).toHaveLength(state.players.p1.hand.length);
  });
});

describe("projectState: decks", () => {
  it.each(SEATS)("shows both decks of both players only as handles to %s", (viewer) => {
    const state = richState();
    const view = projectState(state, viewer);
    for (const owner of SEATS) {
      for (const zone of ["mainDeck", "runeDeck"] as const) {
        const projected = view.players[owner][zone];
        expect(projected).toHaveLength(state.players[owner][zone].length);
        projected.forEach((handle, index) => {
          expect(handle).toBe(`?${owner}:${zone}:${index}`);
          expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID, owner });
        });
        for (const real of state.players[owner][zone]) expect(view.cards[real]).toBeUndefined();
      }
    }
  });
});

describe("projectState: permutation invariance", () => {
  it.each([1, 2, 3, 7, 99])(
    "permuting p2's main deck or hand never changes p1's view (seed %i)",
    (seed) => {
      const state = richState();
      const reference = JSON.stringify(projectState(state, "p1"));
      let rng = seedRng(seed);
      for (const zone of ["mainDeck", "hand", "runeDeck"] as const) {
        const permuted = shuffle(rng, state.players.p2[zone]);
        rng = permuted.rng;
        const other = withZone(state, "p2", zone, permuted.items);
        expect(JSON.stringify(projectState(other, "p1"))).toBe(reference);
      }
      // Both at once, plus p1's own decks (secret to p1 too).
      const deck = shuffle(rng, state.players.p2.mainDeck);
      const hand = shuffle(deck.rng, state.players.p2.hand);
      const ownDeck = shuffle(hand.rng, state.players.p1.mainDeck);
      const both = withZone(
        withZone(withZone(state, "p2", "mainDeck", deck.items), "p2", "hand", hand.items),
        "p1",
        "mainDeck",
        ownDeck.items,
      );
      expect(JSON.stringify(projectState(both, "p1"))).toBe(reference);
    },
  );

  it("does not let a hidden card be tracked by its id across zones", () => {
    const state = richState();
    // Swap the real cards between p2's hand and deck: a different game, same view.
    const p2 = state.players.p2;
    const swapped = withZone(
      withZone(state, "p2", "hand", [p2.mainDeck[0]!, ...p2.hand.slice(1)]),
      "p2",
      "mainDeck",
      [p2.hand[0]!, ...p2.mainDeck.slice(1)],
    );
    expect(projectState(swapped, "p1")).toEqual(projectState(state, "p1"));
  });
});

describe("projectState: facedown zone", () => {
  it("shows the facedown card to its controller and a handle to the opponent", () => {
    const state = richState();
    const real = facedownOf(state);

    const forP2 = projectState(state, "p2");
    expect(facedownOf(forP2)).toBe(real);
    expect(forP2.cards[real]).toEqual(state.cards[real]);

    const forP1 = projectState(state, "p1");
    const handle = facedownOf(forP1);
    expect(handle).not.toBeNull();
    expect(isHandle(handle)).toBe(true);
    expect(handle).toBe("?p2:facedown.1:0");
    expect(forP1.cards[handle]).toMatchObject({
      defId: HIDDEN_DEF_ID,
      owner: "p2",
      controller: "p2",
    });
    expect(forP1.cards[real]).toBeUndefined();
  });

  it("hides by controller, not owner", () => {
    const state = richState();
    const real = facedownOf(state);
    const stolen: GameState = {
      ...state,
      cards: { ...state.cards, [real]: { ...state.cards[real]!, controller: "p1" } },
    };
    expect(facedownOf(projectState(stolen, "p1"))).toBe(real);
    expect(isHandle(facedownOf(projectState(stolen, "p2")))).toBe(true);
  });

  it("keeps an empty facedown zone empty", () => {
    const state = richState();
    expect(projectState(state, "p1").battlefields[0]!.facedown).toBeNull();
  });
});

describe("projectState: public zones", () => {
  it("shows trash, banishment, base, champion and legend zones, battlefields and chain the same to both", () => {
    const state = richState();
    const a = projectState(state, "p1");
    const b = projectState(state, "p2");
    for (const owner of SEATS) {
      for (const zone of ["trash", "banishment", "base", "championZone", "legendZone"] as const) {
        expect(a.players[owner][zone]).toEqual(state.players[owner][zone]);
        expect(b.players[owner][zone]).toEqual(state.players[owner][zone]);
        for (const cid of state.players[owner][zone]) {
          expect(a.cards[cid]).toEqual(state.cards[cid]);
          expect(b.cards[cid]).toEqual(state.cards[cid]);
        }
      }
      expect(a.players[owner].points).toBe(state.players[owner].points);
    }
    state.battlefields.forEach((bf, index) => {
      for (const view of [a, b]) {
        expect(view.battlefields[index]!.card).toBe(bf.card);
        expect(view.battlefields[index]!.units).toEqual(bf.units);
        expect(view.cards[bf.card]).toEqual(state.cards[bf.card]);
      }
    });
    expect(a.chain).toEqual(state.chain);
    expect(b.chain).toEqual(state.chain);
    for (const view of [a, b]) {
      expect(view.turn).toEqual(state.turn);
      expect(view.status).toEqual(state.status);
      expect(view.seq).toBe(state.seq);
    }
  });
});

describe("projectState: conservation and rng", () => {
  it.each(SEATS)("passes assertConservation for %s", (viewer) => {
    const state = richState();
    const view = projectState(state, viewer);
    expect(() => assertConservation(view)).not.toThrow();
    expect(Object.keys(view.cards)).toHaveLength(Object.keys(state.cards).length);
  });

  it("scrubs the rng so the seed never reaches a client", () => {
    const seed = 0xdeadbeef;
    const state = richState(seed);
    for (const viewer of SEATS) {
      const view = projectState(state, viewer);
      expect(view.rng).toEqual({ state: 0 });
      expect(JSON.stringify(view)).not.toContain(String(seed >>> 0));
    }
  });

  it("does not modify the input state", () => {
    const state = richState();
    const before = JSON.stringify(state);
    projectState(state, "p1");
    expect(JSON.stringify(state)).toBe(before);
  });

  it("is deterministic", () => {
    const state = richState();
    expect(projectState(state, "p1")).toEqual(projectState(state, "p1"));
  });
});

describe("projectState: generic sweep", () => {
  it("relabels a hidden id in a new field, as value and as key", () => {
    const state = richState();
    const hidden = state.players.p2.hand[1]!;
    const facedown = facedownOf(state);
    const visible = state.players.p1.base[0]!;
    const withField = {
      ...state,
      testField: {
        target: hidden,
        nested: [{ card: hidden }, { card: visible }, { card: facedown }],
        byCard: { [hidden]: 1 },
      },
    } as GameState & { testField: unknown };

    const view = projectState(withField, "p1") as typeof withField;
    const text = JSON.stringify(view);
    expect(text).not.toContain(`"${hidden}"`);
    expect(text).not.toContain(`"${facedown}"`);
    const field = view.testField as {
      target: string;
      nested: { card: string }[];
      byCard: Record<string, number>;
    };
    expect(isHandle(field.target)).toBe(true);
    expect(field.target.startsWith("?p2:hand:")).toBe(true);
    expect(field.nested[0]!.card).toBe(field.target);
    expect(field.nested[1]!.card).toBe(visible);
    expect(field.nested[2]!.card).toBe("?p2:facedown.1:0");
    expect(Object.keys(field.byCard)).toEqual([field.target]);

    // The owner of the hand sees the real id.
    const own = projectState(withField, "p2") as typeof withField;
    expect((own.testField as { target: string }).target).toBe(hidden);
  });

  it("gives a relabelled hidden card a label that does not depend on its position", () => {
    const state = richState();
    const p2 = state.players.p2;
    const at = (hand: readonly CardInstanceId[]) =>
      projectState(
        { ...withZone(state, "p2", "hand", hand), probe: p2.hand[0] } as GameState,
        "p1",
      );
    const reversed = [...p2.hand].reverse();
    expect(at(p2.hand)).toEqual(at(reversed));
  });
});

describe("visibleCards", () => {
  it("lists exactly the real ids that survive in the projection", () => {
    const state = richState();
    for (const viewer of SEATS) {
      const visible = visibleCards(state, viewer);
      const projected = projectState(state, viewer);
      const real = Object.keys(projected.cards).filter((key) => !isHandle(key));
      expect([...visible].sort()).toEqual(real.sort());
    }
  });
});

describe("resolveHandles", () => {
  const probe = (state: GameState, seat: Seat, value: unknown) =>
    resolveHandles(state, seat, { type: "concede", seat, probe: value } as never) as unknown as {
      probe: unknown;
    };
  const rejectedAs = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(IllegalIntentError);
      return { code: (error as IllegalIntentError).code, message: (error as Error).message };
    }
    throw new Error("expected a rejection");
  };

  it("passes real visible ids through", () => {
    const state = richState();
    const own = [state.players.p2.hand[0], state.players.p1.base[0], facedownOf(state)];
    expect(probe(state, "p2", own).probe).toEqual(own);
  });

  it.each([
    ["the opponent's hand", "?p2:hand:0"],
    ["the seat's own (secret) deck", "?p1:mainDeck:1"],
    ["an unknown position", "?p1:hand:99"],
    ["the opponent's facedown card", "?p2:facedown.1:0"],
  ])("rejects a handle of %s", (_label, handle) => {
    expect(rejectedAs(() => probe(richState(), "p1", handle)).code).toBe("invalid_reference");
  });

  it("does not resolve a relabelled reference to a different card", () => {
    const state = richState();
    const deep = { ...state, choose: state.players.p1.mainDeck[1] } as GameState;
    const label = (projectState(deep, "p1") as GameState & { choose: string }).choose;
    expect(isHandle(label)).toBe(true);
    expect(() => probe(deep, "p1", label)).toThrow(IllegalIntentError);
  });

  it("rejects a hidden real id exactly like an id that does not exist", () => {
    const state = richState();
    const hidden = rejectedAs(() => probe(state, "p1", state.players.p2.hand[0]));
    const retired = rejectedAs(() => probe(state, "p1", "c999"));
    expect(hidden.code).toBe("invalid_reference");
    expect(retired.code).toBe(hidden.code);
    expect(hidden.message.replace(/c\d+/, "")).toBe(retired.message.replace(/c\d+/, ""));
  });

  it("leaves an intent with no card references unchanged", () => {
    const state = richState();
    const intent = { type: "concede", seat: "p2", expectedSeq: 0 } as const;
    expect(resolveHandles(state, "p2", intent)).toEqual(intent);
  });
});

describe("private observations in partially hidden zones", () => {
  it("hides the observation metadata and positions while preserving counts and valid references", () => {
    const before = richState();
    const seen = before.players.p1.mainDeck[1]!;
    const hidden = before.players.p1.mainDeck[0]!;
    const state = produce(before, (draft) => {
      draft.cards[seen]!.seenBy = ["p1"];
      draft.cards[draft.battlefields[0]!.units[0]!]!.seenBy = ["p2"];
    });
    const own = projectState(state, "p1");
    expect(own.players.p1.mainDeck[0]).toBe(seen);
    expect(own.players.p1.mainDeck).toHaveLength(before.players.p1.mainDeck.length);
    expect(own.cards[seen]?.defId).toBe(before.cards[seen]!.defId);
    expect(JSON.stringify(own)).not.toContain("seenBy");
    expect(projectState(state, "p2")).toEqual(projectState(before, "p2"));
    const permuted = produce(state, (draft) => {
      draft.players.p1.mainDeck.reverse();
    });
    expect(projectState(permuted, "p1")).toEqual(own);
    expect(() => assertConservation(own)).not.toThrow();
    const intent = { type: "decide", seat: "p1", decisionId: "test", answer: [hidden] } as const;
    expect(() => resolveHandles(state, "p1", intent)).toThrow("Unknown card reference");
  });
});
