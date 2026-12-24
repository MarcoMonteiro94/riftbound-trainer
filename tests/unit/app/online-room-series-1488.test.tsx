// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import type { RemoteMatchController } from "@/lib/sim/client";
import { MatchSession, type RoomView, type SeriesView } from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let onMessage: (message: unknown) => void;
let controller: RemoteMatchController;

vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: { handlers: { onMessage: (message: unknown) => void } }) => {
    onMessage = options.handlers.onMessage;
    return { status: "connected", send: () => true, close: vi.fn(), dispose: vi.fn() };
  },
}));
// Um router estável: a página reconecta quando ele muda.
const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/offline/OfflineProvider", () => ({ useIsOnline: () => true }));
// A mesa não importa aqui: só o controller que a página entrega a ela.
vi.mock("@/app/online/online-table", () => ({
  OnlineTable: (props: { controller: RemoteMatchController }) => {
    controller = props.controller;
    return null;
  },
}));
vi.mock("@/app/online/match-found-modal", () => ({ MatchFoundModal: () => null }));

const { OnlineRoom } = await import("@/app/online/room/online-room");

const scenario = SCENARIOS.incinerate;
const snapshot = MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
  initialIntents: scenario.intents,
}).snapshotFor("p1");

const seat = (id: "p1" | "p2") => ({ seat: id, name: id, connected: true, ready: true });

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "playing",
  seed: 7,
  seats: { p1: seat("p1"), p2: seat("p2") },
  matchId: snapshot.matchId,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

const SERIES: SeriesView = {
  id: "series-1",
  bestOf: 3,
  phase: "game",
  game: 1,
  wins: { p1: 0, p2: 0 },
  games: [{ matchId: snapshot.matchId, done: false, winner: null }],
  usedBattlefields: { p1: [], p2: [] },
  winner: null,
  endedBy: null,
  sideboardCount: { p1: 0, p2: 0 },
};

let container: HTMLDivElement;
let root: Root;

const receive = (message: unknown) => act(() => onMessage(message));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<OnlineRoom code={ROOM.code} />));
  receive({
    type: "welcome",
    v: 1,
    role: "player",
    seat: "p1",
    roomCode: ROOM.code,
    token: "token",
    room: ROOM,
    snapshot,
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("OnlineRoom and the series (#1488)", () => {
  it("hands the series message to the controller", () => {
    expect(controller.getSeries()).toBeNull();
    receive({ type: "series", v: 1, series: SERIES });
    expect(controller.getSeries()?.view).toEqual(SERIES);
  });

  it("gives the series only the errors the server marks as its own", () => {
    receive({ type: "series", v: 1, series: SERIES });
    const refusal = { type: "error", v: 1, code: "storage_error", message: "Not saved" };
    receive({ ...refusal, about: "series" });
    expect(controller.getSeries()?.error).toBeNull();

    act(() => void controller.concedeSeries());
    receive({ type: "error", v: 1, code: "rate_limited", message: "Too many messages" });
    expect(controller.getSeries()).toMatchObject({ pending: "concede", error: null });
    receive({ ...refusal, about: "series" });
    expect(controller.getSeries()).toMatchObject({ pending: null, error: "Not saved" });
  });
});
