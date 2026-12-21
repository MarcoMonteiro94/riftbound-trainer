import { describe, expect, it } from "vitest";
import type { RoomView, SeatView } from "@/lib/sim/online";
import {
  deckKeyForSummary,
  syncSelectedDeckKey,
  type OnlineDeckOption,
} from "@/app/online/online-decks";

const DECKS: readonly OnlineDeckOption[] = [
  {
    kind: "starter",
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
  },
  {
    kind: "starter",
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
  {
    kind: "saved",
    id: "deck-1",
    name: "Saved Garen",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
];

function roomWithDeck(deck: SeatView | undefined): RoomView {
  return {
    code: "ROOM2345",
    hostSeat: "p1",
    status: "lobby",
    seed: 7,
    seats: { p1: deck },
    matchId: null,
    rematch: { status: "idle", votes: [] },
    spectatorCount: 0,
    canSpectate: false,
    practice: false,
    mode: "casual",
  };
}

describe("lobby selected deck sync (#1119)", () => {
  it("derives the starter key from the server seat deck after reload", () => {
    expect(
      deckKeyForSummary(DECKS, {
        name: "Garen – Might of Demacia",
        legend: "Garen - Might of Demacia",
      }),
    ).toBe("starter:garen");
  });

  it("uses the server deck instead of the seat default when the local key is null", () => {
    const room = roomWithDeck({
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
      deck: {
        name: "Garen – Might of Demacia",
        legend: "Garen - Might of Demacia",
        champion: "Garen - Commander",
      },
    });
    expect(syncSelectedDeckKey(null, DECKS, "p1", room)).toBe("starter:garen");
  });

  it("keeps the correct saved deck key when its summary still matches", () => {
    const room = roomWithDeck({
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
      deck: {
        name: "Saved Garen",
        legend: "Garen - Might of Demacia",
        champion: "Garen - Commander",
      },
    });
    expect(syncSelectedDeckKey("saved:deck-1", DECKS, "p1", room)).toBe("saved:deck-1");
  });

  it("falls back to the seat default only when the room has no deck", () => {
    const room = roomWithDeck({
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
    });
    expect(syncSelectedDeckKey(null, DECKS, "p1", room)).toBe("starter:annie");
  });
});
