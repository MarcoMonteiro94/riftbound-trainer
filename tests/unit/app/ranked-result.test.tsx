// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRemoteMatchController } from "@/lib/sim/client";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { OnlineRankedResult } from "@/app/online/slots/ranked-result";
import { OnlineTable } from "@/app/online/online-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

function mockMatchMedia(reducedMotion: boolean) {
  let reduced = reducedMotion;
  const listeners = new Map<string, Set<() => void>>();
  const matchMedia = vi.fn((query: string) => {
    const media = {
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
    };
    return {
      ...media,
      addEventListener: (_type: string, cb: () => void) => {
        const set = listeners.get(query) ?? new Set();
        set.add(cb);
        listeners.set(query, set);
      },
      removeEventListener: (_type: string, cb: () => void) => listeners.get(query)?.delete(cb),
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    };
  });
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    setReduced(next: boolean) {
      reduced = next;
      for (const set of listeners.values()) for (const cb of set) cb();
    },
  };
}

function finishedSnapshot(): MatchSnapshot {
  const scenario = SCENARIOS.opening;
  const session = MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
  const applied = session.apply("p2", {
    intentId: "concede-1",
    expectedSeq: session.state.seq,
    intent: { type: "concede", seat: "p2" },
  });
  expect(applied.ok).toBe(true);
  return { ...session.snapshotFor("p1"), mode: "ranked" };
}

function renderResult(snapshot: MatchSnapshot = finishedSnapshot()) {
  const connection = new FakeConnection();
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat: "p1",
    initial: snapshot,
  });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <OnlineRankedResult />
      </MatchProvider>,
    ),
  );
  return { controller, snapshot };
}

function sendResult(
  controller: ReturnType<typeof createRemoteMatchController>,
  snapshot: MatchSnapshot,
  previousRating: number,
  rating: number,
  extra: { peakRating?: number; games?: number } = {},
) {
  const message: ServerMessage = {
    type: "rankedResult",
    v: PROTOCOL_VERSION,
    matchId: snapshot.matchId,
    result: {
      matchId: snapshot.matchId,
      season: "2026-12",
      previousRating,
      profile: {
        season: "2026-12",
        rating,
        peakRating: extra.peakRating ?? Math.max(previousRating, rating),
        games: extra.games ?? 1,
        wins: rating >= previousRating ? 1 : 0,
        losses: rating < previousRating ? 1 : 0,
      },
    },
    error: null,
  };
  act(() => controller.applyServerMessage(message));
}

const text = (testId: string) =>
  container.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? null;

describe("OnlineRankedResult (#1177)", () => {
  it("shows loading first, then the own rating with delta, peak, games, rank and progress", () => {
    mockMatchMedia(true);
    const { controller, snapshot } = renderResult();
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("loading");
    expect(text("ranked-result-loading")).toBe("Updating rating…");

    sendResult(controller, snapshot, 1200, 1216, { peakRating: 1216, games: 1 });
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("ready");
    expect(text("ranked-result-previous")).toBe("1200");
    expect(text("ranked-result-rating")).toBe("1216");
    expect(text("ranked-result-delta")).toBe("+16");
    expect(
      container.querySelector('[data-testid="ranked-result-delta"]')?.getAttribute("data-sign"),
    ).toBe("positive");
    expect(text("ranked-result-tier")).toBe("Rookie");
    expect(text("ranked-result-next")).toBe("84 to Iron");
    expect(text("ranked-result-meta")).toBe("Peak 1216Games 1");
    expect(
      container
        .querySelector('[data-testid="ranked-result-progress"]')
        ?.getAttribute("aria-valuenow"),
    ).toBe("16");
    expect(container.querySelector('[data-testid="ranked-result-change"]')).toBeNull();
    expect(container.querySelector('[data-testid="ranked-result-leaderboard"]')).toBeNull();
  });

  it("shows a negative delta for a loss and a red semantic sign", () => {
    mockMatchMedia(true);
    const { controller, snapshot } = renderResult();
    sendResult(controller, snapshot, 1200, 1184, { peakRating: 1200 });
    expect(text("ranked-result-delta")).toBe("\u221216");
    expect(
      container.querySelector('[data-testid="ranked-result-delta"]')?.getAttribute("data-sign"),
    ).toBe("negative");
    expect(text("ranked-result-rating")).toBe("1184");
  });

  it("highlights promotion and keeps demotion discreet", () => {
    mockMatchMedia(true);
    const promoted = renderResult();
    sendResult(promoted.controller, promoted.snapshot, 1495, 1511, { games: 3 });
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-change"),
    ).toBe("promoted");
    expect(text("ranked-result-change")).toBe("Promoted to Silver!");
    expect(text("ranked-result-tier")).toBe("Silver");
    expect(
      container.querySelector(".emblemBox[data-tier='silver']") ??
        container.querySelector('[data-tier="silver"]'),
    ).not.toBeNull();
    expect(text("ranked-result-next")).toBe("89 to Gold");

    act(() => root.unmount());
    root = createRoot(container);
    const demoted = renderResult();
    sendResult(demoted.controller, demoted.snapshot, 1305, 1289, { games: 3 });
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-change"),
    ).toBe("demoted");
    expect(text("ranked-result-change")).toBe("Demoted to Rookie");
    expect(text("ranked-result-tier")).toBe("Rookie");
    expect(text("ranked-result-delta")).toBe("\u221216");
  });

  it("animates the counter from before to after and jumps with reduced motion", () => {
    const media = mockMatchMedia(false);
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    let nextFrame = 1;
    const frames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextFrame++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    const flush = (at: number) => {
      now = at;
      const pending = [...frames.entries()];
      frames.clear();
      act(() => {
        for (const [, cb] of pending) cb(now);
      });
    };

    const { controller, snapshot } = renderResult();
    sendResult(controller, snapshot, 1200, 1216);
    expect(text("ranked-result-rating")).toBe("1200");
    flush(300);
    expect(text("ranked-result-rating")).toBe("1214");
    flush(600);
    expect(text("ranked-result-rating")).toBe("1216");

    act(() => root.unmount());
    root = createRoot(container);
    media.setReduced(true);
    const reduced = renderResult(finishedSnapshot());
    sendResult(reduced.controller, reduced.snapshot, 1200, 1216);
    expect(text("ranked-result-rating")).toBe("1216");
  });

  it("shows the server error with a link to the leaderboard", () => {
    mockMatchMedia(true);
    const { controller, snapshot } = renderResult();
    act(() =>
      controller.applyServerMessage({
        type: "rankedResult",
        v: PROTOCOL_VERSION,
        matchId: snapshot.matchId,
        result: null,
        error: "Ranked rating is unavailable.",
      }),
    );
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("error");
    expect(text("ranked-result-error")).toBe("Rating update unavailable");
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-testid="ranked-result-leaderboard"]',
    );
    expect(link?.textContent).toBe("View leaderboard");
    expect(link?.getAttribute("href")).toBe("/leaderboard");
  });

  it("clears the previous result when a new match result fails", () => {
    mockMatchMedia(true);
    const { controller, snapshot } = renderResult();
    sendResult(controller, snapshot, 1200, 1216);
    expect(text("ranked-result-previous")).toBe("1200");
    act(() =>
      controller.applyServerMessage({
        type: "rankedResult",
        v: PROTOCOL_VERSION,
        matchId: snapshot.matchId,
        result: null,
        error: "Ranked rating is unavailable.",
      }),
    );
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("error");
    expect(container.querySelector('[data-testid="ranked-result-previous"]')).toBeNull();
    expect(text("ranked-result-error")).toBe("Rating update unavailable");
  });

  it("turns a missing server reply into an error after the timeout", () => {
    vi.useFakeTimers();
    mockMatchMedia(true);
    renderResult();
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("loading");
    act(() => vi.advanceTimersByTime(8000));
    expect(
      container.querySelector('[data-testid="ranked-result"]')?.getAttribute("data-state"),
    ).toBe("error");
    vi.useRealTimers();
  });
});

describe("Ranked result slot placement", () => {
  const ROOM = {
    code: "ROOM2345",
    hostSeat: "p1" as const,
    status: "finished" as const,
    seed: 31,
    seats: {
      p1: { seat: "p1" as const, name: "Ana", connected: true, ready: true },
      p2: { seat: "p2" as const, name: "Bia", connected: true, ready: true },
    },
    matchId: "match-x",
    rematch: { status: "idle" as const, votes: [] },
    spectatorCount: 0,
    canSpectate: false,
    practice: false,
    mode: "ranked" as const,
  };

  it("renders the rating panel only for a ranked room", () => {
    mockMatchMedia(true);
    const snapshot = finishedSnapshot();
    const ranked = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: snapshot,
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={ranked}
          seat="p1"
          room={ROOM}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const result = container.querySelector('[data-testid="game-result"]');
    expect(result?.querySelector('[data-testid="ranked-result"]')).not.toBeNull();

    const casual = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: { ...snapshot, mode: "casual" },
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={casual}
          seat="p1"
          room={{ ...ROOM, mode: "casual" }}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const casualResult = container.querySelector('[data-testid="game-result"]');
    expect(casualResult?.querySelector('[data-testid="ranked-result"]')).toBeNull();
  });
});
