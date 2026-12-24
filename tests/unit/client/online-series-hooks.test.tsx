// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { createRemoteMatchController, type RemoteMatchController } from "@/lib/sim/client";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  useSeries,
  useSeriesSecondsLeft,
  useSideboardDraft,
  type SeriesControls,
  type SideboardDraftControls,
} from "@/lib/sim/client/react/online-series";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { MatchSession, type ClientMessage, type SeriesView } from "@/lib/sim/online";
import type { OnlineConnection } from "@/lib/sim/online/connection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scenario = SCENARIOS.incinerate;
const snapshot = MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
  initialIntents: scenario.intents,
}).snapshotFor("p1");

const list: DeckList = { ...STARTER_DECKS[0]!, sideboard: [{ name: "Abandon", count: 2 }] };
const sent: DeckList = {
  ...list,
  mainDeck: list.mainDeck
    .map((entry) => (entry.name === "Pouty Poro" ? { ...entry, count: 2 } : entry))
    .concat({ name: "Abandon", count: 1 }),
  sideboard: [
    { name: "Abandon", count: 1 },
    { name: "Pouty Poro", count: 1 },
  ],
};

const between = (deadlineIn: number, ready = false): SeriesView => ({
  id: "series-1",
  bestOf: 3,
  phase: "between",
  game: 2,
  wins: { p1: 0, p2: 1 },
  games: [{ matchId: snapshot.matchId, done: true, winner: "p2" }],
  usedBattlefields: { p1: [], p2: [] },
  winner: null,
  endedBy: null,
  between: {
    deadlineAt: Date.now() + deadlineIn,
    remainingMs: deadlineIn,
    sideboarding: true,
    chooser: "p1",
    ready: { p1: ready, p2: false },
    canUnready: true,
  },
  sideboardCount: { p1: 2, p2: 0 },
  deck: list,
});

let container: HTMLDivElement;
let root: Root;
let controller: RemoteMatchController;
let messages: ClientMessage[];
let series: SeriesControls;
let secondsLeft: number | null;
let sideboard: SideboardDraftControls | null;

interface Values {
  readonly series: SeriesControls;
  readonly secondsLeft: number | null;
  readonly sideboard: SideboardDraftControls | null;
}

function Probe({ report }: { readonly report: (values: Values) => void }) {
  report({
    series: useSeries(),
    secondsLeft: useSeriesSecondsLeft(),
    sideboard: useSideboardDraft(),
  });
  return null;
}

const report = (values: Values) => {
  ({ series, secondsLeft, sideboard } = values);
};

const receive = (view: SeriesView) =>
  act(() => controller.applyServerMessage({ type: "series", v: 1, series: view }));

beforeEach(() => {
  vi.useFakeTimers();
  messages = [];
  const connection: OnlineConnection = {
    status: "connected",
    send: (message) => messages.push(message) > 0,
    close: () => {},
    dispose: () => {},
  };
  controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat: "p1",
    initial: snapshot,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <Probe report={report} />
      </MatchProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("series hooks (#1488)", () => {
  it("have nothing before the server sends a series", () => {
    expect(series).toMatchObject({ series: null, canReady: false, canConcede: false });
    expect(secondsLeft).toBeNull();
    expect(sideboard).toBeNull();
  });

  it("count the window down by the second", () => {
    receive(between(90_000));
    expect(secondsLeft).toBe(90);
    act(() => void vi.advanceTimersByTime(2_000));
    expect(secondsLeft).toBe(88);
    act(() => void vi.advanceTimersByTime(200_000));
    expect(secondsLeft).toBe(0);
  });

  it("ready, take it back and concede through the controller", () => {
    receive(between(90_000));
    expect(series).toMatchObject({ canReady: true, canUnready: false, canConcede: true });
    act(() => void series.ready({}));
    expect(messages.at(-1)).toMatchObject({ type: "seriesReady", game: 2, swaps: [] });
    expect(series.canReady).toBe(false);
    receive(between(90_000, true));
    expect(series.canUnready).toBe(true);
    act(() => void series.unready());
    expect(messages.at(-1)).toMatchObject({ type: "seriesUnready", game: 2 });
    receive(between(90_000));
    act(() => void series.concede());
    expect(messages.at(-1)).toMatchObject({ type: "seriesConcede" });
  });

  it("move cards one at a time and only send once the count is right", () => {
    receive(between(90_000));
    act(() => sideboard!.move("Abandon", "sideboard"));
    expect(sideboard!.problem).toBe("Take 1 card out");
    act(() => void sideboard!.send());
    expect(messages).toEqual([]);

    act(() => sideboard!.move("Pouty Poro", "main"));
    expect(sideboard!.problem).toBeNull();
    act(() => void sideboard!.send());
    expect(messages.at(-1)).toMatchObject({
      type: "seriesReady",
      swaps: [{ out: "Pouty Poro", in: "Abandon" }],
    });
  });

  it("choose a champion and reset to the list of the previous game", () => {
    receive(between(90_000));
    expect(sideboard!.champions).toContain("Annie - Stubborn");
    act(() => sideboard!.chooseChampion("Annie - Stubborn"));
    expect(sideboard!.draft.champion).toBe("Annie - Stubborn");
    act(() => sideboard!.reset());
    expect(sideboard!.draft.champion).toBe(list.champion);
  });

  it("show a list already sent after a reconnect, locked while ready", () => {
    receive({ ...between(90_000, true), deck: sent, previousDeck: list });
    expect(sideboard!.list).toEqual(list);
    expect(sideboard!.ready).toBe(true);
    expect(sideboard!.draft.sideboard).toMatchObject({ Abandon: 1, "Pouty Poro": 1 });
    act(() => sideboard!.move("Abandon", "sideboard"));
    expect(sideboard!.draft.sideboard).toMatchObject({ Abandon: 1 });
  });

  it("send the last complete deck before the window closes on a wrong count", () => {
    receive(between(10_000));
    act(() => sideboard!.move("Abandon", "sideboard"));
    act(() => sideboard!.move("Pouty Poro", "main"));
    act(() => sideboard!.move("Abandon", "sideboard"));
    expect(sideboard!.problem).toBe("Take 1 card out");
    act(() => void vi.advanceTimersByTime(6_000));
    expect(messages).toEqual([]);
    act(() => void vi.advanceTimersByTime(1_000));
    expect(messages).toEqual([
      {
        type: "seriesReady",
        v: 1,
        game: 2,
        swaps: [{ out: "Pouty Poro", in: "Abandon" }],
      },
    ]);
    // The screen shows what was sent, and it is not sent twice.
    expect(sideboard!.problem).toBeNull();
    act(() => void vi.advanceTimersByTime(3_000));
    expect(messages).toHaveLength(1);
  });

  it("send a complete draft that was never confirmed before the window closes", () => {
    receive(between(5_000));
    act(() => sideboard!.move("Abandon", "sideboard"));
    act(() => sideboard!.move("Pouty Poro", "main"));
    act(() => void vi.advanceTimersByTime(2_000));
    expect(messages.at(-1)).toMatchObject({
      type: "seriesReady",
      swaps: [{ out: "Pouty Poro", in: "Abandon" }],
    });
  });

  it("send nothing at the deadline when there is nothing to change or already ready", () => {
    receive(between(5_000));
    act(() => sideboard!.move("Abandon", "sideboard"));
    act(() => void vi.advanceTimersByTime(6_000));
    expect(messages).toEqual([]);
    receive({ ...between(5_000, true), game: 3 });
    act(() => void vi.advanceTimersByTime(6_000));
    expect(messages).toEqual([]);
  });

  it("start the next window from its list, and have no draft after a draw", () => {
    receive(between(90_000));
    act(() => sideboard!.move("Abandon", "sideboard"));
    receive({ ...between(90_000), game: 3 });
    expect(sideboard!.draft.sideboard).toEqual({ Abandon: 2 });
    const drawn = between(30_000);
    receive({ ...drawn, between: { ...drawn.between!, sideboarding: false } });
    expect(sideboard).toBeNull();
  });
});
