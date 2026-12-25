// @vitest-environment jsdom
/**
 * Aba antiga numa melhor de 3 (#1488): o sideboard e o resultado tomam o lugar
 * da mesa (e do aviso dela), então os dois precisam dizer por que pararam.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OnlineTable } from "@/app/online/online-table";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { createRemoteMatchController } from "@/lib/sim/client";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { MatchSession, type RoomView, type SeriesView } from "@/lib/sim/online";
import type { OnlineConnection } from "@/lib/sim/online/connection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPLACED = "This seat was opened in another tab.";

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "playing",
  seed: 31,
  seats: {
    p1: { seat: "p1", name: "Ana", connected: true, ready: true },
    p2: { seat: "p2", name: "Bia", connected: true, ready: true },
  },
  matchId: "match-x",
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
  bestOf: 3,
};

/** Game 1, already conceded by p1: what is behind both windows. */
const finished = () => {
  const scenario = SCENARIOS.opening;
  const session = MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
  const applied = session.apply("p1", {
    intentId: "concede-1",
    expectedSeq: session.state.seq,
    intent: { type: "concede", seat: "p1" },
  });
  expect(applied.ok).toBe(true);
  return session.snapshotFor("p1");
};

const list: DeckList = { ...STARTER_DECKS[0]!, sideboard: [{ name: "Abandon", count: 2 }] };

const series = (matchId: string, over: boolean): SeriesView => ({
  id: "series-1",
  bestOf: 3,
  phase: over ? "over" : "between",
  game: over ? 1 : 2,
  wins: { p1: 0, p2: 1 },
  games: [{ matchId, done: true, winner: "p2" }],
  usedBattlefields: { p1: [], p2: [] },
  winner: over ? "p2" : null,
  endedBy: over ? "concede" : null,
  ...(over
    ? {}
    : {
        between: {
          deadlineAt: Date.now() + 90_000,
          remainingMs: 90_000,
          sideboarding: true,
          chooser: "p1" as const,
          ready: { p1: true, p2: false },
          canUnready: true,
        },
      }),
  sideboardCount: { p1: 2, p2: 0 },
  deck: list,
});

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
});

function renderReplaced(over: boolean) {
  const snapshot = finished();
  const connection: OnlineConnection = {
    status: "closed",
    send: () => false,
    close: () => {},
    dispose: () => {},
  };
  const controller = createRemoteMatchController({
    connection,
    roomCode: ROOM.code,
    seat: "p1",
    initial: snapshot,
  });
  controller.applyServerMessage({ type: "series", v: 1, series: series(snapshot.matchId, over) });
  act(() =>
    root.render(
      <OnlineTable
        controller={controller}
        seat="p1"
        room={ROOM}
        connection="closed"
        error={REPLACED}
        onLeaveRoom={() => undefined}
      />,
    ),
  );
}

const alerts = (testId: string) =>
  [...container.querySelectorAll(`[data-testid="${testId}"] [role="alert"]`)].map(
    (node) => node.textContent,
  );

describe("a replaced tab in a best of 3", () => {
  it("says why on the sideboard", () => {
    renderReplaced(false);
    expect(alerts("series-sideboard")).toContain(REPLACED);
  });

  it("says why on the series result", () => {
    renderReplaced(true);
    expect(alerts("series-result")).toContain(REPLACED);
  });

  it("says it once, not on the table behind too", () => {
    renderReplaced(true);
    expect(container.textContent!.split(REPLACED)).toHaveLength(2);
  });

  it("turns off Rematch and Watch room", () => {
    window.history.replaceState(null, "", `/online/room/${ROOM.code}`);
    renderReplaced(true);
    const result = container.querySelector('[data-testid="series-result"]')!;
    expect(
      result.querySelector<HTMLButtonElement>('[data-testid="online-rematch"]')!.disabled,
    ).toBe(true);
    const watch = result.querySelector<HTMLButtonElement>('[data-testid="watch-link-result"]')!;
    expect(watch.tagName).toBe("BUTTON");
    expect(watch.disabled).toBe(true);
    // A disabled Rematch looks like its disabled neighbor, not like the gold action.
    const rematch = result.querySelector<HTMLButtonElement>('[data-testid="online-rematch"]')!;
    expect(rematch.dataset.primary).toBeUndefined();
    expect(rematch.className).not.toMatch(/primary/);
    expect(rematch.className).toMatch(/secondary/);
  });

  it("does not invite to a rematch it cannot send", () => {
    renderReplaced(true);
    expect(container.textContent).toContain("The result is final for both players.");
    expect(container.textContent).not.toContain("Rematch or leave the room");
  });

  it("names the winner of a lost series with the winner's games first", () => {
    renderReplaced(true);
    expect(container.textContent).toContain("Player 2 wins the series 1–0");
  });
});
