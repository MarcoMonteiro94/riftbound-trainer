// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GameState, Seat } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  type ClientMessage,
  type MatchClocks,
  type PresenceView,
  type RematchView,
  type RoomView,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  deriveLifecycleResult,
  deriveLifecycleWaiting,
  derivePriorityState,
} from "@/lib/sim/client/online/priority-state";
import { PriorityNotice } from "@/app/online/slots/priority-notice";
import { LifecycleResultNotice, LifecycleWaitingNotice } from "@/app/online/slots/lifecycle-notice";
import { OnlineTable } from "@/app/online/online-table";
import { OpponentNameProvider } from "@/components/table/opponent-name";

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

function scenarioSession(id: keyof typeof SCENARIOS): MatchSession {
  const scenario = SCENARIOS[id];
  return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
}

const PRESENCE: PresenceView = {
  seats: {
    p1: { connected: true, name: "Ana" },
    p2: { connected: true, name: "Bia" },
  },
  spectators: 0,
};

const CLOCKS: MatchClocks = { actionDeadlineAt: {}, disconnectDeadlineAt: {} };
const REMATCH: RematchView = { status: "idle", votes: [] };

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
  rematch: REMATCH,
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

function sessionSnapshot(session: MatchSession, seat: Seat) {
  return session.snapshotFor(seat, { clocks: CLOCKS, presence: PRESENCE, rematch: REMATCH });
}

function remoteController(session: MatchSession, seat: Seat) {
  const snapshot = sessionSnapshot(session, seat);
  return createRemoteMatchController({
    connection: new FakeConnection(),
    roomCode: ROOM.code,
    seat,
    initial: snapshot,
  });
}

function renderNotice(
  controller: ReturnType<typeof remoteController>,
  seat: Seat,
  opponentName: string,
  node: ReactNode = <PriorityNotice room={ROOM} seat={seat} />,
) {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <OpponentNameProvider value={opponentName}>{node}</OpponentNameProvider>
      </MatchProvider>,
    ),
  );
}

function spyViews(controller: ReturnType<typeof remoteController>): Seat[] {
  const views: Seat[] = [];
  const original = controller.getView.bind(controller);
  controller.getView = (target) => {
    views.push(target);
    return original(target);
  };
  return views;
}

describe("derivePriorityState (pure)", () => {
  it("derives your Priority on the chain from the projected view and legal intents", () => {
    const session = scenarioSession("spell-on-chain");
    const snapshot = sessionSnapshot(session, "p1");
    const state = derivePriorityState({
      seat: "p1",
      view: snapshot.view,
      legalIntents: snapshot.legal,
      opponentName: "Bia",
    });
    expect(state).toMatchObject({
      status: "priority",
      holder: "p1",
      yours: true,
      waiting: false,
      action: "passPriority",
      resolves: true,
      chainSize: 1,
      showdown: false,
      title: "You have Priority",
      detail: "You have Priority on the Chain.",
      hint: "Respond, or Resolve the top item.",
    });
  });

  it("derives waiting for the opponent's Priority on the chain", () => {
    const session = scenarioSession("spell-on-chain");
    const snapshot = sessionSnapshot(session, "p2");
    const state = derivePriorityState({
      seat: "p2",
      view: snapshot.view,
      legalIntents: snapshot.legal,
      opponentName: "Ana",
    });
    expect(state).toMatchObject({
      status: "priority",
      holder: "p1",
      yours: false,
      waiting: true,
      action: null,
      title: "Waiting for Ana",
      detail: "Ana has Priority on the Chain.",
      hint: "You'll get Priority if Ana passes.",
    });
  });

  it("derives Focus and Pass Focus in a Showdown for both seats", () => {
    const session = scenarioSession("showdown");
    const mine = sessionSnapshot(session, "p1");
    const state = derivePriorityState({
      seat: "p1",
      view: mine.view,
      legalIntents: mine.legal,
      opponentName: "Bia",
    });
    expect(state).toMatchObject({
      status: "focus",
      holder: "p1",
      yours: true,
      waiting: false,
      action: "passFocus",
      chainSize: 0,
      showdown: true,
      title: "You have Focus",
      detail: "You have Focus in the Showdown.",
      hint: "Play a Reaction or Pass Focus.",
    });

    const theirs = sessionSnapshot(session, "p2");
    const waiting = derivePriorityState({
      seat: "p2",
      view: theirs.view,
      legalIntents: theirs.legal,
      opponentName: "Ana",
    });
    expect(waiting).toMatchObject({
      status: "focus",
      holder: "p1",
      yours: false,
      waiting: true,
      action: null,
      title: "Waiting for Ana",
      detail: "Ana has Focus in the Showdown.",
      hint: "You'll get Focus if Ana passes.",
    });
  });

  it("uses only legal intents for the hint (no playable card -> pass only)", () => {
    const session = scenarioSession("showdown");
    const snapshot = sessionSnapshot(session, "p1");
    const noPlay: typeof snapshot.legal = snapshot.legal.filter(
      (intent) => intent.type !== "playCard",
    );
    const state = derivePriorityState({
      seat: "p1",
      view: snapshot.view,
      legalIntents: noPlay,
      opponentName: "Bia",
    });
    expect(state?.hint).toBe("Pass Focus when you're done.");
    expect(state?.action).toBe("passFocus");
  });

  it("derives a pending decision for the decider and for the seat waiting", () => {
    const session = scenarioSession("decision-opponent");
    const waitingSnap = sessionSnapshot(session, "p1");
    // The projected decision hides the other seat's options.
    expect(waitingSnap.view.pendingDecision?.options).toEqual([null, null]);
    const waiting = derivePriorityState({
      seat: "p1",
      view: waitingSnap.view,
      legalIntents: waitingSnap.legal,
      opponentName: "Bia",
    });
    expect(waiting).toMatchObject({
      status: "decision",
      holder: "p2",
      deciding: "p2",
      yours: false,
      waiting: true,
      action: null,
      title: "Waiting for Bia",
      detail: "Bia has a decision to make.",
      hint: "You can act once the decision is answered.",
    });

    const mineSnap = sessionSnapshot(session, "p2");
    const mine = derivePriorityState({
      seat: "p2",
      view: mineSnap.view,
      legalIntents: mineSnap.legal,
      opponentName: "Ana",
    });
    expect(mine).toMatchObject({
      status: "decision",
      holder: "p2",
      deciding: "p2",
      yours: true,
      waiting: false,
      action: null,
      title: "Your Decision",
      detail: "You have a decision to make.",
      hint: "Answer the decision to continue.",
    });
  });

  it("derives turn ownership and the legal hint in a neutral Main phase", () => {
    const session = scenarioSession("main-phase");
    const mineSnap = sessionSnapshot(session, "p1");
    const mine = derivePriorityState({
      seat: "p1",
      view: mineSnap.view,
      legalIntents: mineSnap.legal,
      opponentName: "Bia",
    });
    expect(mine).toMatchObject({
      status: "turn",
      holder: "p1",
      yours: true,
      waiting: false,
      action: "endTurn",
      title: "Your Turn",
      detail: "It's your turn.",
      hint: "Play a card or End Turn.",
    });

    const theirsSnap = sessionSnapshot(session, "p2");
    const theirs = derivePriorityState({
      seat: "p2",
      view: theirsSnap.view,
      legalIntents: theirsSnap.legal,
      opponentName: "Ana",
    });
    expect(theirs).toMatchObject({
      status: "turn",
      holder: "p1",
      yours: false,
      waiting: true,
      action: null,
      title: "Waiting for Ana",
      detail: "Ana has the turn.",
      hint: "The table updates when Ana acts.",
    });
  });

  it("is null outside a playing match (setup or finished)", () => {
    const opening = scenarioSession("opening");
    const snap = sessionSnapshot(opening, "p1");
    expect(
      derivePriorityState({
        seat: "p1",
        view: snap.view,
        legalIntents: snap.legal,
        opponentName: "Bia",
      }),
    ).toBeNull();

    opening.apply("p2", {
      intentId: "concede-1",
      expectedSeq: opening.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const done = sessionSnapshot(opening, "p1");
    expect(
      derivePriorityState({
        seat: "p1",
        view: done.view,
        legalIntents: done.legal,
        opponentName: "Bia",
      }),
    ).toBeNull();
  });
});

describe("deriveLifecycleWaiting / deriveLifecycleResult", () => {
  function baseSetup(): GameState {
    const view = scenarioSession("opening").state;
    return {
      ...view,
      status: { kind: "setup" },
      setup: {
        ...view.setup!,
        picked: { p1: false, p2: false },
        coinWinner: null,
      },
    };
  }

  it("derives each setup waiting state for the seat not acting", () => {
    const base = baseSetup();
    const picked = { ...base, setup: { ...base.setup!, picked: { p1: true, p2: false } } };
    expect(
      deriveLifecycleWaiting({ ...picked, turn: { ...picked.turn, phase: "battlefield" } }, "p1"),
    ).toEqual({
      seat: "p2",
      reason: "battlefield",
    });
    expect(
      deriveLifecycleWaiting({ ...picked, turn: { ...picked.turn, phase: "battlefield" } }, "p2"),
    ).toBeNull();

    const toss = { ...base, setup: { ...base.setup!, coinWinner: "p2" as const } };
    expect(
      deriveLifecycleWaiting({ ...toss, turn: { ...toss.turn, phase: "turnOrder" } }, "p1"),
    ).toEqual({
      seat: "p2",
      reason: "turnOrder",
    });
    expect(
      deriveLifecycleWaiting({ ...toss, turn: { ...toss.turn, phase: "turnOrder" } }, "p2"),
    ).toBeNull();

    const mulligan = {
      ...base,
      turn: {
        ...base.turn,
        phase: "mulligan" as const,
        mulliganPending: { p1: false, p2: true },
      },
    };
    expect(deriveLifecycleWaiting(mulligan, "p1")).toEqual({ seat: "p2", reason: "mulligan" });
    expect(deriveLifecycleWaiting(mulligan, "p2")).toBeNull();
    const both = {
      ...mulligan,
      turn: { ...mulligan.turn, mulliganPending: { p1: true, p2: true } },
    };
    expect(deriveLifecycleWaiting(both, "p1")).toBeNull();
    expect(deriveLifecycleWaiting(both, "p2")).toBeNull();

    const ready = {
      ...base,
      turn: { ...base.turn, phase: "ready" as const, firstPlayer: "p2" as const },
    };
    expect(deriveLifecycleWaiting(ready, "p1")).toEqual({ seat: "p2", reason: "start" });
    expect(deriveLifecycleWaiting(ready, "p2")).toBeNull();
  });

  it("derives the result only when finished, from the viewer's perspective", () => {
    const session = scenarioSession("opening");
    expect(deriveLifecycleResult(session.state, "p1")).toBeNull();
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    expect(deriveLifecycleResult(session.state, "p1")).toEqual({ winner: "p1", outcome: "win" });
    expect(deriveLifecycleResult(session.state, "p2")).toEqual({ winner: "p1", outcome: "loss" });
  });
});

describe("PriorityNotice component", () => {
  it("shows your Priority and the legal hint without reading the other seat's view", () => {
    const session = scenarioSession("spell-on-chain");
    const controller = remoteController(session, "p1");
    const views = spyViews(controller);
    renderNotice(controller, "p1", "Bia");
    const notice = container.querySelector('[data-testid="online-priority-notice"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute("data-status")).toBe("priority");
    expect(notice?.getAttribute("data-holder")).toBe("you");
    expect(container.querySelector('[data-testid="online-priority-title"]')?.textContent).toBe(
      "You have Priority",
    );
    expect(container.querySelector('[data-testid="online-priority-detail"]')?.textContent).toBe(
      "You have Priority on the Chain.",
    );
    expect(container.querySelector('[data-testid="online-priority-hint"]')?.textContent).toBe(
      "Respond, or Resolve the top item.",
    );
    expect(views.length).toBeGreaterThan(0);
    expect(views.every((seat) => seat === "p1")).toBe(true);
  });

  it("shows the waiting state for the opponent's decision", () => {
    const session = scenarioSession("decision-opponent");
    const controller = remoteController(session, "p1");
    const views = spyViews(controller);
    renderNotice(controller, "p1", "Bia");
    const notice = container.querySelector('[data-testid="online-priority-notice"]')!;
    expect(notice.getAttribute("data-status")).toBe("decision");
    expect(notice.getAttribute("data-holder")).toBe("opponent");
    expect(notice.getAttribute("data-waiting")).toBe("true");
    expect(container.textContent).toContain("Waiting for Bia");
    expect(container.textContent).toContain("Bia has a decision to make.");
    expect(container.textContent).not.toContain("Yes");
    expect(container.textContent).not.toContain("No");
    expect(views.every((seat) => seat === "p1")).toBe(true);
  });

  it("shows waiting for the opponent's Focus in a Showdown", () => {
    const session = scenarioSession("showdown");
    const controller = remoteController(session, "p2");
    renderNotice(controller, "p2", "Ana");
    const notice = container.querySelector('[data-testid="online-priority-notice"]')!;
    expect(notice.getAttribute("data-status")).toBe("focus");
    expect(notice.getAttribute("data-holder")).toBe("opponent");
    expect(container.textContent).toContain("Waiting for Ana");
    expect(container.textContent).toContain("Ana has Focus in the Showdown.");
    expect(container.querySelector('[data-testid="online-priority-hint"]')?.textContent).toBe(
      "You'll get Focus if Ana passes.",
    );
  });

  it("renders inside OnlineTable from the seat's projected view only", () => {
    const session = scenarioSession("spell-on-chain");
    const controller = remoteController(session, "p1");
    const views = spyViews(controller);
    act(() =>
      root.render(
        <OnlineTable
          controller={controller}
          seat="p1"
          room={ROOM}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="online-priority-notice"]')).not.toBeNull();
    expect(container.textContent).toContain("You have Priority");
    expect(views.every((seat) => seat === "p1")).toBe(true);

    const waitingController = remoteController(session, "p2");
    const waitingViews = spyViews(waitingController);
    act(() =>
      root.render(
        <OnlineTable
          controller={waitingController}
          seat="p2"
          room={ROOM}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.textContent).toContain("Waiting for Ana");
    expect(waitingViews.every((seat) => seat === "p2")).toBe(true);
  });
});

describe("lifecycle notices", () => {
  it("shows waiting only for the seat that waits on the opponent's mulligan", () => {
    const session = scenarioSession("opening");
    // p1 locked in first; p2 still has to choose (#1030).
    const applied = session.apply("p1", {
      intentId: "m-1",
      expectedSeq: session.state.seq,
      intent: { type: "mulligan", seat: "p1", cardIds: [] },
    });
    expect(applied.ok).toBe(true);
    const viewer = "p1";
    const waitingController = remoteController(session, viewer);
    const views = spyViews(waitingController);
    renderNotice(waitingController, viewer, "Bia", <LifecycleWaitingNotice />);
    const notice = container.querySelector('[data-testid="online-lifecycle-waiting"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute("data-waiting")).toBe("mulligan");
    expect(notice?.textContent).toContain("Online match");
    expect(notice?.textContent).toContain("Bia");
    expect(views.every((seat) => seat === viewer)).toBe(true);

    const actingController = remoteController(session, "p2");
    renderNotice(actingController, "p2", "Bia", <LifecycleWaitingNotice />);
    expect(container.querySelector('[data-testid="online-lifecycle-waiting"]')).toBeNull();
  });

  it("shows the result notice only after the match finished", () => {
    const session = scenarioSession("opening");
    const controller = remoteController(session, "p1");
    renderNotice(controller, "p1", "Bia", <LifecycleResultNotice />);
    expect(container.querySelector('[data-testid="online-lifecycle-result"]')).toBeNull();

    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const finishedController = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: sessionSnapshot(session, "p1"),
    });
    renderNotice(finishedController, "p1", "Bia", <LifecycleResultNotice />);
    const notice = container.querySelector('[data-testid="online-lifecycle-result"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute("data-outcome")).toBe("win");
    expect(notice?.textContent).toContain("The result is final for both players.");
    expect(notice?.textContent).toContain("Rematch or leave the room");
  });

  it("shows that the opponent left and the rematch was cancelled after the result", () => {
    const session = scenarioSession("opening");
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: session.snapshotFor("p1", {
        clocks: CLOCKS,
        presence: {
          seats: {
            p1: { connected: true, name: "Ana" },
            p2: { connected: false, name: "Bia" },
          },
          spectators: 0,
        },
        rematch: REMATCH,
      }),
    });
    renderNotice(controller, "p1", "Bia", <LifecycleResultNotice />);
    const left = container.querySelector('[data-testid="online-result-opponent-left"]');
    expect(left?.textContent).toBe("Bia left the room. The rematch was cancelled.");
    const notice = container.querySelector('[data-testid="online-lifecycle-result"]');
    expect(notice?.textContent).toContain("The result is final.");
    expect(notice?.textContent).not.toContain("Rematch or leave");
  });
});
