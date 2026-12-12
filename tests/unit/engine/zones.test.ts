import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  assertConservation,
  cardInstanceId,
  isBoardZone,
  locateCard,
  moveCard,
  type CardInstanceId,
  type GameState,
  type ZoneRef,
} from "@/lib/sim/engine";
import { makeState } from "./fixtures";

const id = cardInstanceId;

function move(
  state: GameState,
  card: string,
  to: ZoneRef,
): { state: GameState; id: CardInstanceId } {
  let moved = id(card);
  const next = produce(state, (draft) => {
    moved = moveCard(draft, id(card), to);
  });
  return { state: next, id: moved };
}

describe("zones", () => {
  it("knows which zones are on the board (107) and which are not (108)", () => {
    for (const zone of ["base", "battlefield", "facedown", "legendZone"] as const) {
      expect(isBoardZone(zone)).toBe(true);
    }
    for (const zone of [
      "chain",
      "trash",
      "championZone",
      "mainDeck",
      "runeDeck",
      "banishment",
      "hand",
    ] as const) {
      expect(isBoardZone(zone)).toBe(false);
    }
  });

  it("locates a card", () => {
    const state = makeState();
    expect(locateCard(state, id("c3"))).toEqual({ zone: "hand", seat: "p1" });
    expect(locateCard(state, id("c1"))).toEqual({ zone: "mainDeck", seat: "p1" });
    expect(locateCard(state, id("c9"))).toEqual({ zone: "battlefieldCard", battlefield: 0 });
    expect(locateCard(state, id("nope"))).toBeNull();
  });

  describe("moveCard (124)", () => {
    it("gives a card leaving a non-board zone a new id and a clean slate", () => {
      const before = makeState();
      const { state, id: newId } = move(before, "c3", { zone: "base", seat: "p1" });
      expect(newId).not.toBe("c3");
      expect(state.cards[id("c3")]).toBeUndefined();
      expect(state.cards[newId]).toMatchObject({
        id: newId,
        defId: "unit",
        owner: "p1",
        controller: "p1",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      });
      expect(state.players.p1.hand).toEqual([]);
      expect(state.players.p1.base).toContain(newId);
      expect(state.nextInstance).toBe(before.nextInstance + 1);
      assertConservation(state);
    });

    it("clears damage, exhaustion and control when a card enters a non-board zone", () => {
      const base = makeState();
      const damaged = produce(base, (draft) => {
        draft.cards[id("c5")]!.damage = 2;
        draft.cards[id("c5")]!.exhausted = true;
        draft.cards[id("c5")]!.controller = "p2";
      });
      const { state, id: newId } = move(damaged, "c5", { zone: "trash", seat: "p1" });
      expect(newId).not.toBe("c5");
      expect(state.cards[newId]).toMatchObject({
        owner: "p1",
        controller: "p1",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      });
      expect(state.players.p1.trash).toEqual([newId]);
      assertConservation(state);
    });

    it("keeps the id and the modifications on a board-to-board move", () => {
      const damaged = produce(makeState(), (draft) => {
        draft.cards[id("c5")]!.damage = 1;
        draft.cards[id("c5")]!.exhausted = true;
      });
      const { state, id: sameId } = move(damaged, "c5", {
        zone: "battlefield",
        battlefield: 0,
        slot: "units",
      });
      expect(sameId).toBe("c5");
      expect(state.cards[id("c5")]).toMatchObject({ damage: 1, exhausted: true });
      expect(state.battlefields[0]!.units).toEqual(["c5"]);
      expect(state.players.p1.base).toEqual([]);
      expect(state.nextInstance).toBe(damaged.nextInstance);
      assertConservation(state);
    });

    it("derives ids deterministically", () => {
      const a = move(makeState(), "c3", { zone: "trash", seat: "p1" });
      const b = move(makeState(), "c3", { zone: "trash", seat: "p1" });
      expect(a.id).toBe(b.id);
      expect(a.state).toEqual(b.state);
    });

    it("puts a card on top or bottom of a deck (top = index 0)", () => {
      const top = move(makeState(), "c3", { zone: "mainDeck", seat: "p1", position: "top" });
      expect(top.state.players.p1.mainDeck).toEqual([top.id, "c1", "c2"]);
      const bottom = move(makeState(), "c3", { zone: "mainDeck", seat: "p1", position: "bottom" });
      expect(bottom.state.players.p1.mainDeck).toEqual(["c1", "c2", bottom.id]);
    });

    it("respects the facedown zone occupancy of one (107.3.b)", () => {
      // 107.3.c: only a player who controls the battlefield can have a card there.
      const controlled = produce(makeState(), (draft) => {
        draft.battlefields[0]!.controller = "p1";
      });
      const first = move(controlled, "c3", { zone: "facedown", battlefield: 0 });
      expect(first.state.battlefields[0]!.facedown).toBe(first.id);
      assertConservation(first.state);
      expect(() => move(first.state, "c7", { zone: "facedown", battlefield: 0 })).toThrow(
        /occupied/,
      );
    });

    it("puts a card on the chain and takes it off", () => {
      const onChain = move(makeState(), "c3", { zone: "chain", payload: { type: "spell" } });
      expect(onChain.state.chain.items).toEqual([
        {
          id: expect.any(String),
          kind: "card",
          controller: "p1",
          status: "pending",
          sourceId: onChain.id,
          payload: { type: "spell" },
        },
      ]);
      const resolved = move(onChain.state, onChain.id, { zone: "base", seat: "p1" });
      expect(resolved.id).not.toBe(onChain.id);
      expect(resolved.state.chain.items).toEqual([]);
      assertConservation(resolved.state);
    });

    it("lets the mover set the controller (191) and keeps a Base to its controller (107.1.c)", () => {
      const played = produce(makeState(), (draft) => {
        moveCard(
          draft,
          id("c3"),
          { zone: "battlefield", battlefield: 0, slot: "units" },
          { controller: "p2" },
        );
      });
      const [unit] = played.battlefields[0]!.units;
      expect(played.cards[unit!]).toMatchObject({ owner: "p1", controller: "p2" });
      assertConservation(played);
      expect(() => move(makeState(), "c3", { zone: "base", seat: "p2" })).toThrow(/controlled/);
      expect(() => move(makeState(), "c5", { zone: "base", seat: "p2" })).toThrow(/controlled/);
      const stolen = produce(makeState(), (draft) => {
        moveCard(draft, id("c5"), { zone: "base", seat: "p2" }, { controller: "p2" });
      });
      expect(stolen.cards[id("c5")]).toMatchObject({ owner: "p1", controller: "p2" });
      expect(stolen.players.p2.base).toContain("c5");
    });

    it("only puts a card in its owner's hand, deck, trash or banishment", () => {
      for (const zone of ["hand", "trash", "banishment"] as const) {
        expect(() => move(makeState(), "c5", { zone, seat: "p2" })).toThrow(/belongs to p1/);
      }
      expect(() =>
        move(makeState(), "c5", { zone: "mainDeck", seat: "p2", position: "top" }),
      ).toThrow(/belongs to p1/);
    });

    it("refuses to mint an id that already exists", () => {
      const behind: GameState = { ...makeState(), nextInstance: 3 };
      expect(() => move(behind, "c3", { zone: "trash", seat: "p1" })).toThrow(/already exists/);
    });

    it("throws for an unknown card or battlefield", () => {
      expect(() => move(makeState(), "nope", { zone: "trash", seat: "p1" })).toThrow(/nope/);
      expect(() =>
        move(makeState(), "c5", { zone: "battlefield", battlefield: 4, slot: "units" }),
      ).toThrow();
    });
  });
});
