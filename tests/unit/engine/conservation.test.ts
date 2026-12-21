import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  assertConservation,
  cardInstanceId,
  chainItemId,
  ConservationError,
  moveCard,
  type GameState,
} from "@/lib/sim/engine";
import { makeState } from "./fixtures";

const c3 = (state: GameState) => state.cards[cardInstanceId("c3")]!;

describe("assertConservation", () => {
  it("accepts a consistent state", () => {
    expect(() => assertConservation(makeState())).not.toThrow();
  });

  it("throws when a card is in two zones", () => {
    const state = makeState();
    const broken: GameState = {
      ...state,
      players: { ...state.players, p1: { ...state.players.p1, trash: ["c3" as never] } },
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
    expect(() => assertConservation(broken)).toThrow(/c3/);
  });

  it("throws when a card is twice in the same zone", () => {
    const state = makeState();
    const p1 = state.players.p1;
    const broken: GameState = {
      ...state,
      players: { ...state.players, p1: { ...p1, hand: [...p1.hand, ...p1.hand] } },
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("throws for a zone id that is not in cards (orphan id)", () => {
    const state = makeState();
    const broken: GameState = {
      ...state,
      chain: {
        ...state.chain,
        items: [
          {
            id: chainItemId("ch99"),
            kind: "card",
            controller: "p1",
            status: "finalized",
            sourceId: cardInstanceId("ghost"),
            payload: { type: "spell" },
          },
        ],
      },
    };
    expect(() => assertConservation(broken)).toThrow(/ghost/);
  });

  it("does not mistake an Object.prototype key for a known card", () => {
    const state = makeState();
    const p1 = state.players.p1;
    const broken: GameState = {
      ...state,
      players: { ...state.players, p1: { ...p1, trash: [cardInstanceId("constructor")] } },
    };
    expect(() => assertConservation(broken)).toThrow(/constructor/);
  });

  it("throws for a card that is in no zone", () => {
    const state = makeState();
    const lost = { ...c3(state), id: cardInstanceId("lost") };
    const broken: GameState = { ...state, cards: { ...state.cards, [lost.id]: lost } };
    expect(() => assertConservation(broken)).toThrow(/lost/);
  });

  it("throws when a card is keyed under a different id", () => {
    const state = makeState();
    const broken: GameState = {
      ...state,
      cards: { ...state.cards, [c3(state).id]: { ...c3(state), id: cardInstanceId("c99") } },
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("checks battlefield units, facedown cards and the battlefield card itself", () => {
    const state = makeState();
    const bf = state.battlefields[0]!;
    const twice: GameState = {
      ...state,
      battlefields: [{ ...bf, units: ["c5" as never] }],
    };
    expect(() => assertConservation(twice)).toThrow(/c5/);
    const facedownOrphan: GameState = {
      ...state,
      battlefields: [{ ...bf, facedown: cardInstanceId("hidden") }],
    };
    expect(() => assertConservation(facedownOrphan)).toThrow(/hidden/);
  });

  it("throws when an attached card is not at its Top-Most Card's Location (718.5.c)", () => {
    const unit = cardInstanceId("c5");
    const gear = cardInstanceId("c3");
    const broken = produce(makeState(), (draft) => {
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== gear);
      draft.players.p1.base.push(gear);
      draft.cards[gear]!.attachedTo = unit;
      draft.cards[unit]!.attachments = [gear];
      moveCard(draft, unit, { zone: "battlefield", battlefield: 0, slot: "units" });
    });
    expect(() => assertConservation(broken)).toThrow(ConservationError);
    expect(() => assertConservation(broken)).toThrow(/c3/);
  });
});
