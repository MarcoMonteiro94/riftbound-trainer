import { describe, expect, it } from "vitest";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type RankedResultView,
  type RematchView,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";

const V = PROTOCOL_VERSION;

class FakeConnection implements OnlineConnection {
  status: ConnectionStatus = "connected";
  readonly sent: ClientMessage[] = [];
  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.sent.push(message);
    return true;
  }
  close(): void {
    this.status = "closed";
  }
  dispose(): void {
    this.status = "closed";
  }
}

function snapshot(overrides: Partial<MatchSnapshot> = {}): MatchSnapshot {
  return {
    matchId: "match-1",
    seq: 3,
    view: {} as MatchSnapshot["view"],
    defs: {},
    legal: [],
    log: [],
    clocks: { actionDeadlineAt: {}, disconnectDeadlineAt: {} },
    presence: {
      seats: {
        p1: { connected: true, name: "Ana" },
        p2: { connected: true, name: "Bia" },
      },
      spectators: 0,
    },
    rematch: { status: "idle", votes: [] },
    practice: false,
    mode: "ranked",
    history: { canUndo: false, canRedo: false, position: 0, total: 0 },
    ...overrides,
  };
}

function rankedResult(matchId: string, previousRating: number, rating: number): RankedResultView {
  return {
    matchId,
    season: "2026-12",
    previousRating,
    profile: {
      season: "2026-12",
      rating,
      peakRating: Math.max(previousRating, rating),
      games: 1,
      wins: rating > previousRating ? 1 : 0,
      losses: rating > previousRating ? 0 : 1,
    },
  };
}

function controllerFor(initial: MatchSnapshot) {
  return createRemoteMatchController({
    connection: new FakeConnection(),
    roomCode: "ROOM2345",
    seat: "p1",
    initial,
  });
}

describe("Client ranked result across rematch (#1241)", () => {
  it("clears the previous rankedResult when an error result arrives", () => {
    const controller = controllerFor(
      snapshot({ rankedResult: rankedResult("match-1", 1500, 1484) }),
    );
    expect(controller.getRankedResult()?.profile.rating).toBe(1484);

    controller.applyServerMessage({
      type: "rankedResult",
      v: V,
      matchId: "match-1",
      result: null,
      error: "Ranked rating is unavailable.",
    });
    expect(controller.getRankedResult()).toBeNull();
    expect(controller.getRankedResultError()).toBe("Ranked rating is unavailable.");
  });

  it("resets the ranked result on matchStart and ignores an incoming result for another match", () => {
    const controller = controllerFor(
      snapshot({ rankedResult: rankedResult("match-1", 1500, 1484) }),
    );
    const next = snapshot({ matchId: "match-2", seq: 0, rankedResult: undefined });
    // Even a stale server snapshot carrying the previous result is not trusted.
    controller.applyServerMessage({
      type: "matchStart",
      v: V,
      snapshot: { ...next, rankedResult: rankedResult("match-1", 1500, 1484) },
    });
    expect(controller.getRankedResult()).toBeNull();
    expect(controller.getRankedResultError()).toBeNull();

    controller.applyServerMessage({
      type: "rankedResult",
      v: V,
      matchId: "match-1",
      result: rankedResult("match-1", 1500, 1484),
      error: null,
    });
    expect(controller.getRankedResult()).toBeNull();

    controller.applyServerMessage({
      type: "rankedResult",
      v: V,
      matchId: "match-2",
      result: rankedResult("match-2", 1484, 1500),
      error: null,
    });
    expect(controller.getRankedResult()?.profile.rating).toBe(1500);
  });
});

describe("Client welcome rehydration (#1242)", () => {
  it("applies rematch state from a welcome at the same seq", () => {
    const controller = controllerFor(snapshot());
    const waiting: RematchView = { status: "waiting", votes: ["p1"] };
    const message: ServerMessage = {
      type: "welcome",
      v: V,
      role: "player",
      seat: "p2",
      roomCode: "ROOM2345",
      room: {
        code: "ROOM2345",
        hostSeat: "p1",
        status: "finished",
        seats: {},
        matchId: "match-1",
        rematch: waiting,
        spectatorCount: 0,
        canSpectate: false,
        practice: false,
        mode: "ranked",
      },
      snapshot: snapshot({ rematch: waiting }),
    };
    controller.applyServerMessage(message);
    expect(controller.getRematch()).toEqual(waiting);
  });
});
