/**
 * Auxiliares de leitura do caminho rápido (#126): `locatorOf` dá a resposta
 * do `locateCard` com uma passada só, e `readable` lê um draft sem proxies.
 */

import { current, isDraft, produce } from "immer";
import { describe, expect, it } from "vitest";
import { cardInstanceId, SEATS, type CardInstanceId, type GameState } from "@/lib/sim/engine";
import { locateCard, locatorOf } from "@/lib/sim/engine/zones";
import { readable } from "@/lib/sim/engine/readable";
import { playRandom } from "./fixtures/rollout";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

/** Estados de uma partida: cobrem mão, base, battlefields e chain. */
function sampleStates(): GameState[] {
  const states: GameState[] = [];
  playRandom(duelConfigF2(5), DECK_DEFS, 5, 120, ({ state }) => {
    if (state.seq % 8 === 0) states.push(state);
  });
  return states;
}

describe("locatorOf", () => {
  it("answers like locateCard for every card of the states of a match", () => {
    const states = sampleStates();
    expect(states.length).toBeGreaterThan(5);
    const zones = new Set<string>();
    for (const state of states) {
      const locate = locatorOf(state);
      for (const id of Object.keys(state.cards) as CardInstanceId[]) {
        const expected = locateCard(state, id);
        expect(locate(id), id).toEqual(expected);
        if (expected) zones.add(expected.zone);
      }
    }
    expect([...zones]).toEqual(expect.arrayContaining(["hand", "base", "mainDeck", "battlefield"]));
  });

  it("returns null for an unknown card", () => {
    const [state] = sampleStates();
    expect(locatorOf(state!)(cardInstanceId("nope"))).toBeNull();
  });

  it("covers the chain zone and the seats' zones", () => {
    let withChain: GameState | undefined;
    playRandom(duelConfigF2(5), DECK_DEFS, 5, 120, ({ state }) => {
      if (withChain === undefined && state.chain.items.some((item) => item.kind === "card")) {
        withChain = state;
      }
    });
    expect(withChain).toBeDefined();
    const locate = locatorOf(withChain!);
    for (const item of withChain!.chain.items) {
      if (item.kind === "card") expect(locate(item.sourceId!)).toEqual({ zone: "chain" });
    }
    for (const seat of SEATS) {
      for (const id of withChain!.players[seat].hand) {
        expect(locate(id)).toEqual({ zone: "hand", seat });
      }
    }
  });
});

describe("readable", () => {
  const [state] = sampleStates();

  it("is the base state while the draft is untouched", () => {
    produce(state!, (draft) => {
      expect(readable(draft)).toBe(state);
    });
  });

  it("is a snapshot with the writes once the draft was written to", () => {
    produce(state!, (draft) => {
      draft.turn.number += 10;
      const seen = readable(draft);
      expect(seen.turn.number).toBe(state!.turn.number + 10);
      // Not live: a later write does not reach it.
      draft.turn.number += 1;
      expect(seen.turn.number).toBe(state!.turn.number + 10);
    });
  });

  it("returns a plain value as it is", () => {
    expect(readable(state!)).toBe(state);
  });

  it("snapshots nested writes, pushes, splices and deletes like `current`", () => {
    produce(state!, (draft) => {
      const cardId = (Object.keys(draft.cards) as CardInstanceId[])[0]!;
      draft.cards[cardId]!.damage = 3;
      draft.players.p1.hand.push(draft.players.p1.hand[0] ?? cardId);
      draft.players.p2.hand.splice(0, 1);
      delete (draft.turn as { mulliganPending?: unknown }).mulliganPending;
      const seen = readable(draft);
      expect(seen.cards[cardId]!.damage).toBe(3);
      expect(seen.players.p1.hand).toEqual(draft.players.p1.hand);
      expect(seen.players.p2.hand).toEqual(draft.players.p2.hand);
      expect("mulliganPending" in seen.turn).toBe(false);
      expect(seen).toEqual(current(draft));
    });
  });

  it("keeps untouched nested objects by reference", () => {
    produce(state!, (draft) => {
      draft.turn.number += 1;
      const seen = readable(draft);
      expect(seen.cards).toBe(state!.cards);
    });
  });

  it("does not change the snapshot when the draft changes a new object later (#1374)", () => {
    const base: { child: { value: number }; box: { a: number } | null } = {
      child: { value: 1 },
      box: null,
    };
    produce(base, (draft) => {
      draft.child.value = 2;
      draft.box = { a: 1 };
      const seen = readable(draft);
      draft.box.a = 2;
      expect(seen.box!.a).toBe(1);
      expect(current(draft).box!.a).toBe(2);
    });
  });

  it("does not change the snapshot when the draft changes a new array later (#1374)", () => {
    const base: { items: number[] } = { items: [1] };
    produce(base, (draft) => {
      draft.items = [1, 2];
      const seen = readable(draft);
      draft.items.push(3);
      expect(seen.items).toEqual([1, 2]);
      expect(current(draft).items).toEqual([1, 2, 3]);
    });
  });

  it("resolves a draft inside a new object without sharing the object later (#1374)", () => {
    const base: {
      child: { value: number };
      wrap: { child: { value: number }; list: { value: number }[] } | null;
    } = {
      child: { value: 1 },
      wrap: null,
    };
    produce(base, (draft) => {
      draft.child.value = 2;
      draft.wrap = { child: draft.child, list: [draft.child] };
      const seen = readable(draft);
      draft.child.value = 3;
      expect(seen.wrap!.child.value).toBe(2);
      expect(seen.wrap!.list[0]!.value).toBe(2);
      expect(isDraft(seen.wrap!.child)).toBe(false);
      expect(isDraft(seen.wrap!.list[0])).toBe(false);
      expect(current(draft).wrap!.child.value).toBe(3);
    });
  });

  it("copies a new object nested in another new object (#1374)", () => {
    const base: { outer: { inner: { value: number } } | null } = { outer: null };
    produce(base, (draft) => {
      draft.outer = { inner: { value: 1 } };
      const seen = readable(draft);
      draft.outer.inner.value = 2;
      expect(seen.outer!.inner.value).toBe(1);
      expect(current(draft).outer!.inner.value).toBe(2);
    });
  });

  it("keeps a frozen plain object by reference (#1374)", () => {
    const frozen = Object.freeze({ value: 1 });
    const base: { wrap: { frozen: { value: number } } | null } = { wrap: null };
    produce(base, (draft) => {
      draft.wrap = { frozen };
      const seen = readable(draft);
      expect(seen.wrap!.frozen).toBe(frozen);
    });
  });
});
